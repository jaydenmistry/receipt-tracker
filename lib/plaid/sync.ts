import "server-only";
import { and, eq, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { rematch } from "@/lib/bank";
import type { AccountKind } from "@/lib/bank/describe";
import { db, schema } from "@/lib/db";
import type { BankConnection } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { enqueue } from "@/lib/jobs";
import { type ExtractOutcome, todayIso } from "@/lib/receipts/extract";
import { keptForReturns } from "@/lib/send-backs/logic";
import { pickUp } from "./accounts";
import { PlaidError, type PlaidTransaction, syncPage } from "./client";
import { type FeedRow, markOf, plan, toCharge } from "./convert";
import { open } from "./secret";

const k = schema.bankConnections;
const a = schema.bankAccounts;
const c = schema.bankCharges;
const i = schema.bankImports;

/** Only the person can fix these, by signing in at the bank again. */
export const NEEDS_LOGIN = new Set(["ITEM_LOGIN_REQUIRED", "PENDING_EXPIRATION", "PENDING_DISCONNECT", "ACCESS_NOT_GRANTED", "NO_ACCOUNTS", "USER_PERMISSION_REVOKED", "USER_ACCOUNT_REVOKED", "ITEM_LOCKED", "INVALID_CREDENTIALS", "INVALID_UPDATED_USERNAME", "MFA_NOT_SUPPORTED", "PASSWORD_RESET_REQUIRED", "USER_SETUP_REQUIRED"]);

export const syncSoon = (connectionId: string, at?: Date) => enqueue("bank-sync", { connectionId }, { dedupeKey: `bank-sync:${connectionId}`, maxAttempts: 3, runAt: at });

/** Everything new since `cursor`. The bank can change something mid-way: then it starts over from there. */
async function fetchAll(token: string, cursor: string | null) {
  for (let attempt = 1; ; attempt++) {
    // In the order they come: what's taken back after it was handed out is gone, which matters when everything is fetched from the start.
    const feed = new Map<string, PlaidTransaction>();
    const removed = new Set<string>();
    let at = cursor;
    try {
      for (;;) {
        const page = await syncPage(token, at);
        for (const { transaction_id: id } of page.removed) {
          feed.delete(id);
          removed.add(id);
        }
        for (const t of [...page.added, ...page.modified]) {
          feed.set(t.transaction_id, t);
          removed.delete(t.transaction_id);
        }
        at = page.next_cursor || at;
        if (!page.has_more) return { feed: [...feed.values()], removed: [...removed], cursor: at, status: page.transactions_update_status ?? "" };
      }
    } catch (err) {
      if (!(err instanceof PlaidError) || err.code !== "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" || attempt >= 4) throw err;
    }
  }
}

/** Puts what was fetched into each account, all together with the new cursor, so nothing is ever skipped or counted twice. */
async function apply(connection: BankConnection, got: Awaited<ReturnType<typeof fetchAll>>): Promise<number> {
  return db.transaction(async (tx) => {
    // Someone may have disconnected it, or another sync finished first.
    const [now] = await tx.select({ cursor: k.cursor }).from(k).where(eq(k.id, connection.id)).for("update");
    if (!now || now.cursor !== connection.cursor) return 0;
    const today = todayIso();
    let added = 0;
    const accounts = await tx.select().from(a).where(and(eq(a.connectionId, connection.id), isNotNull(a.feedId)));
    const s = schema.sendBacks;
    const returns = accounts.some((x) => x.onlyRefunds) ? await tx.select({ store: s.store, refundedCents: s.refundedCents, refundedOn: s.closedOn }).from(s).where(and(isNull(s.deletedAt), isNotNull(s.store))) : [];
    for (const account of accounts) {
      const [range] = await tx.select().from(i).where(and(eq(i.accountId, account.id), eq(i.source, "feed")));
      if (!range) continue;
      const all = got.feed.flatMap((t) => (t.account_id === account.feedId ? (toCharge(t, account.kind as AccountKind) ?? []) : []));
      const feed = account.onlyRefunds ? all.filter((row) => keptForReturns(row, returns)) : all;
      const known = await tx.select({ id: c.id, fingerprint: c.fingerprint, date: c.date, cents: c.amountCents, key: c.key }).from(c).where(eq(c.accountId, account.id));
      const p = plan(known, feed, got.removed.map(markOf), range.fromDate);
      if (p.drop.length) await tx.delete(c).where(inArray(c.id, p.drop));
      // What kind it is stays, if it's still the same charge: someone may have said it does need a receipt.
      const kind = (row: FeedRow) => sql`case when ${c.description} = ${row.description} and ${c.amountCents} = ${row.cents} then ${c.kind} else ${row.kind} end`;
      for (const { id, row } of p.update) await tx.update(c).set({ fingerprint: row.mark, date: row.date, bought: row.bought, posted: row.posted, description: row.description, key: row.key, amountCents: row.cents, kind: kind(row) }).where(eq(c.id, id));
      const always = new Set((await tx.select({ key: schema.bankIgnores.key }).from(schema.bankIgnores).where(eq(schema.bankIgnores.accountId, account.id))).map((x) => x.key));
      for (let n = 0; n < p.add.length; n += 500) {
        const values = p.add.slice(n, n + 500).map((row) => ({ accountId: account.id, importId: range.id, date: row.date, bought: row.bought, posted: row.posted, description: row.description, key: row.key, amountCents: row.cents, kind: row.kind, ignored: always.has(row.key), fingerprint: row.mark }));
        added += (await tx.insert(c).values(values).onConflictDoNothing().returning({ id: c.id })).length;
      }
      // Says which days this account is covered for, like an uploaded file does.
      await tx.update(i).set({ toDate: today, added: sql`(select count(*) from bank_charges x where x.import_id = ${range.id})` }).where(eq(i.id, range.id));
    }
    await tx.update(k).set({ cursor: got.cursor, complete: got.status === "HISTORICAL_UPDATE_COMPLETE", syncedAt: new Date(), status: "ok", problem: null }).where(eq(k.id, connection.id));
    return added;
  });
}

/** Charges still come in when only this goes wrong. It's tried again with the next ones. */
async function newAccounts(connection: BankConnection, token: string): Promise<boolean> {
  try {
    return await pickUp(connection, token);
  } catch (err) {
    if (err instanceof PlaidError && NEEDS_LOGIN.has(err.code)) throw err;
    console.error("looking for new accounts failed", err);
    return false;
  }
}

export async function runBankSync(connectionId: string): Promise<ExtractOutcome> {
  const cfg = env.plaid;
  const [row] = await db.select({ connection: k, disabled: schema.user.disabled }).from(k).innerJoin(schema.user, eq(schema.user.id, k.userId)).where(eq(k.id, connectionId));
  if (!cfg || !row || row.disabled || row.connection.status === "setup") return { kind: "done" };
  const { connection } = row;
  try {
    const token = open(connection.token, cfg.tokenKey, connection.itemId);
    // Accounts they've allowed since come first, so their charges are in what's fetched.
    if (await newAccounts(connection, token)) connection.cursor = null;
    const got = await fetchAll(token, connection.cursor);
    const young = Date.now() - connection.createdAt.getTime() < 60 * 60_000;
    // Just connected: Plaid is still asking the bank.
    if (got.status === "NOT_READY" && young) return { kind: "defer", until: new Date(Date.now() + 15_000), reason: "the bank isn't ready yet" };
    const added = await apply(connection, got);
    if (added || got.feed.length || got.removed.length) await rematch();
    // The last weeks come first, older ones a few minutes later.
    if (young && got.status !== "HISTORICAL_UPDATE_COMPLETE") return { kind: "defer", until: new Date(Date.now() + 2 * 60_000), reason: "older charges are still on their way" };
    return { kind: "done" };
  } catch (err) {
    if (err instanceof PlaidError && NEEDS_LOGIN.has(err.code)) {
      const [changed] = await db.update(k).set({ status: "login" }).where(and(eq(k.id, connection.id), ne(k.status, "login"))).returning({ id: k.id });
      // Told once, not at every sync.
      if (changed) await enqueue("notify", { kind: "bank_login", bank: connection.bank, userId: connection.userId });
      return { kind: "done" };
    }
    const message = err instanceof Error ? err.message.slice(0, 300) : String(err);
    await db.update(k).set({ problem: message }).where(eq(k.id, connection.id));
    return { kind: "retry", error: message };
  }
}

/** Every few hours: a sync for each bank that's set up, and nobody is needed for. */
export async function queueSyncs(): Promise<void> {
  if (!env.plaid) return;
  await db.delete(schema.bankLinks).where(lt(schema.bankLinks.createdAt, new Date(Date.now() - 86_400_000)));
  for (const { id } of await db.select({ id: k.id }).from(k).where(ne(k.status, "setup"))) await syncSoon(id);
}

/** Someone is looking at the charges: asks the banks now, and gives the worker a few seconds to bring in what's new. Not again within a minute. */
export async function syncNow(): Promise<void> {
  if (!env.plaid) return;
  const due = await db.select({ id: k.id }).from(k).where(and(ne(k.status, "setup"), ne(k.status, "login"), or(isNull(k.syncedAt), lt(k.syncedAt, new Date(Date.now() - 60_000)))));
  if (due.length === 0) return;
  for (const { id } of due) await syncSoon(id);
  const j = schema.jobs;
  const running = and(eq(j.type, "bank-sync"), inArray(j.status, ["pending", "running"]), lte(j.runAt, sql`now()`), inArray(sql`${j.payload}->>'connectionId'`, due.map((x) => x.id)));
  for (let tries = 0; tries < 14 && (await db.$count(j, running)) > 0; tries++) await new Promise((done) => setTimeout(done, 500));
}
