import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db, getPool, schema } from "@/lib/db";

/**
 * A small durable job queue in Postgres. The app inserts; the worker claims
 * with FOR UPDATE SKIP LOCKED (safe with any number of workers) and is woken
 * by NOTIFY so jobs start within milliseconds, with a poll as a safety net.
 */

export type JobType =
  | "extract" // read a receipt with Claude (or fall back to OCR)
  | "find" // find the receipts in a photo of several
  | "bank-sync" // fetch new charges from a connected bank
  | "notify" // send a web push
  | "insights" // monthly AI report
  | "recurring" // detect recurring merchants
  | "products" // link older items to products, for price history
  | "budget-check" // budget threshold alerts for a month
  | "reminders"; // return-window and warranty reminders

export interface EnqueueOptions {
  runAt?: Date;
  dedupeKey?: string;
  maxAttempts?: number;
}

export const JOB_CHANNEL = "receipt_jobs";

export async function enqueue(type: JobType, payload: Record<string, unknown>, opts: EnqueueOptions = {}): Promise<number | null> {
  const rows = await db
    .insert(schema.jobs)
    .values({
      type,
      payload,
      runAt: opts.runAt ?? new Date(),
      dedupeKey: opts.dedupeKey ?? null,
      maxAttempts: opts.maxAttempts ?? 5,
    })
    // A job with the same dedupe key is already pending: keep that one.
    .onConflictDoNothing()
    .returning({ id: schema.jobs.id });
  await db.execute(sql`select pg_notify(${JOB_CHANNEL}, ${type})`);
  return rows[0]?.id ?? null;
}

export async function claimJob(workerId: string, types?: JobType[]): Promise<typeof schema.jobs.$inferSelect | null> {
  const typeFilter = types?.length ? sql`and type in (${sql.join(types.map((t) => sql`${t}`), sql`, `)})` : sql``;
  const res = await db.execute<typeof schema.jobs.$inferSelect>(sql`
    update jobs set status = 'running', attempts = attempts + 1, locked_at = now(), locked_by = ${workerId}
    where id = (
      select id from jobs
      where status = 'pending' and run_at <= now() ${typeFilter}
      order by run_at, id
      for update skip locked
      limit 1
    )
    returning id, type, payload, status, run_at as "runAt", attempts, max_attempts as "maxAttempts",
      last_error as "lastError", dedupe_key as "dedupeKey", locked_at as "lockedAt", locked_by as "lockedBy",
      finished_at as "finishedAt", created_at as "createdAt"
  `);
  return res.rows[0] ?? null;
}

export async function completeJob(id: number): Promise<void> {
  await db.update(schema.jobs).set({ status: "done", finishedAt: new Date(), lastError: null }).where(eq(schema.jobs.id, id));
}

/** Exponential backoff: 30s, 2m, 8m, 32m … capped at 6h. */
export function backoffMs(attempts: number): number {
  return Math.min(30_000 * 4 ** Math.max(0, attempts - 1), 6 * 3_600_000);
}

export async function failJob(job: { id: number; attempts: number; maxAttempts: number }, error: string): Promise<void> {
  const final = job.attempts >= job.maxAttempts;
  await db
    .update(schema.jobs)
    .set({
      status: final ? "failed" : "pending",
      lastError: error.slice(0, 2000),
      runAt: final ? undefined : new Date(Date.now() + backoffMs(job.attempts)),
      finishedAt: final ? new Date() : null,
      lockedAt: null,
      lockedBy: null,
    })
    .where(eq(schema.jobs.id, job.id));
}

/** Put a job back without counting the attempt (e.g. Claude usage limit until a reset time). */
export async function deferJob(id: number, until: Date, reason: string): Promise<void> {
  await db
    .update(schema.jobs)
    .set({
      status: "pending",
      runAt: until,
      lastError: reason.slice(0, 2000),
      attempts: sql`greatest(${schema.jobs.attempts} - 1, 0)`,
      lockedAt: null,
      lockedBy: null,
    })
    .where(eq(schema.jobs.id, id));
}

/** Push every pending job of a type to `until` (all AI work waits out a usage limit together). */
export async function deferAll(type: JobType, until: Date): Promise<void> {
  await db
    .update(schema.jobs)
    .set({ runAt: until })
    .where(and(eq(schema.jobs.type, type), eq(schema.jobs.status, "pending"), lt(schema.jobs.runAt, until)));
}

/** Jobs left 'running' by a crashed worker go back to pending. */
export async function recoverStuckJobs(olderThanMinutes = 15): Promise<number> {
  const res = await db
    .update(schema.jobs)
    .set({ status: "pending", lockedAt: null, lockedBy: null })
    .where(and(eq(schema.jobs.status, "running"), lt(schema.jobs.lockedAt, new Date(Date.now() - olderThanMinutes * 60_000))))
    .returning({ id: schema.jobs.id });
  return res.length;
}

export async function pruneJobs(days = 14): Promise<void> {
  await db
    .delete(schema.jobs)
    .where(and(inArray(schema.jobs.status, ["done", "failed"]), lt(schema.jobs.finishedAt, new Date(Date.now() - days * 86_400_000))));
}

/** LISTEN on a dedicated connection; calls onWake for every NOTIFY. */
export async function listenForJobs(onWake: () => void): Promise<() => Promise<void>> {
  const client = await getPool().connect();
  client.on("notification", () => onWake());
  await client.query(`LISTEN ${JOB_CHANNEL}`);
  return async () => {
    try {
      await client.query(`UNLISTEN ${JOB_CHANNEL}`);
    } finally {
      client.release();
    }
  };
}
