import http from "node:http";
import os from "node:os";
import { Cron } from "croner";
import { assertNoAmbientCredentials, currentAiStatus } from "@/lib/ai";
import { backupProblem, readBackupStatus } from "@/lib/backups";
import { checkMailbox } from "@/lib/email/intake";
import { getPool } from "@/lib/db";
import type { Job } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { claimJob, completeJob, deferJob, enqueue, failJob, listenForJobs, pruneJobs, recoverStuckJobs, type JobType } from "@/lib/jobs";
import { notifySystem } from "@/lib/notify";
import { pruneSplits } from "@/lib/photo/splits";
import { queueSyncs } from "@/lib/plaid/sync";
import { todayIso } from "@/lib/receipts/extract";
import { shiftMonth } from "@/lib/spending/allocate";
import { setSetting } from "@/lib/settings";
import { handlers } from "./handlers";

/**
 * Background worker: reads receipts with Claude and runs scheduled work.
 * Separate process from the web app so a slow Claude call never blocks a page.
 */

assertNoAmbientCredentials("worker");

const workerId = `${os.hostname()}:${process.pid}`;
const slots = env.workerConcurrency;
const POLL_MS = 30_000;
const SHUTDOWN_GRACE_MS = Number(process.env.WORKER_SHUTDOWN_GRACE_MS ?? 190_000);

let stopping = false;
let lastLoopAt = Date.now();
const running = new Set<Promise<void>>();
const waiters = new Set<() => void>();

function log(msg: string, extra?: Record<string, unknown>) {
  console.log(JSON.stringify({ t: new Date().toISOString(), msg, ...extra }));
}

function wakeAll() {
  for (const w of waiters) w();
  waiters.clear();
}

function idle(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      waiters.delete(done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    waiters.add(done);
  });
}

async function runJob(job: Job) {
  const started = Date.now();
  const handler = handlers[job.type as JobType];
  try {
    if (!handler) throw new Error(`unknown job type ${job.type}`);
    const outcome = await handler(job);
    if (outcome.kind === "done") await completeJob(job.id);
    else if (outcome.kind === "defer") await deferJob(job.id, outcome.until, outcome.reason);
    else await failJob(job, outcome.error);
    log("job", { id: job.id, type: job.type, outcome: outcome.kind, ms: Date.now() - started, ...(outcome.kind === "retry" ? { error: outcome.error } : {}) });
  } catch (err) {
    const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
    await failJob(job, message).catch(() => {});
    log("job crashed", { id: job.id, type: job.type, error: message.slice(0, 1000) });
  }
}

async function slot(n: number) {
  while (!stopping) {
    lastLoopAt = Date.now();
    let job: Job | null = null;
    try {
      job = await claimJob(`${workerId}#${n}`);
    } catch (err) {
      log("claim failed", { error: err instanceof Error ? err.message : String(err) });
      await idle(5_000);
      continue;
    }
    if (!job) {
      await idle(POLL_MS);
      continue;
    }
    const p = runJob(job);
    running.add(p);
    await p;
    running.delete(p);
  }
}

function startHealthServer() {
  const port = Number(process.env.WORKER_HEALTH_PORT ?? 8081);
  const server = http.createServer((req, res) => {
    if (req.url !== "/health") {
      res.writeHead(404).end();
      return;
    }
    // A slot either loops at least every POLL_MS or is busy with a job
    // (bounded by the AI timeout), so 5 minutes of silence means stuck.
    const healthy = !stopping && Date.now() - lastLoopAt < 5 * 60_000;
    res.writeHead(healthy ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: healthy, running: running.size, lastLoopAt: new Date(lastLoopAt).toISOString() }));
  });
  server.listen(port, "0.0.0.0");
  return server;
}

async function main() {
  log("worker starting", { workerId, slots, ai: env.aiProvider });
  const recovered = await recoverStuckJobs(0).catch(() => 0);
  if (recovered) log("recovered stuck jobs", { recovered });

  await enqueue("products", {}, { dedupeKey: "products" }).catch(() => null);

  const unlisten = await listenForJobs(wakeAll);
  const health = startHealthServer();
  const tz = env.timezone;

  const crons = [
    new Cron("*/5 * * * *", { timezone: tz, protect: true }, async () => {
      await recoverStuckJobs(15);
    }),
    new Cron("30 3 * * *", { timezone: tz, protect: true }, async () => {
      await pruneJobs(14);
      await pruneSplits(30);
    }),
    // Banks hand Plaid new charges a few times a day.
    new Cron("20 */4 * * *", { timezone: tz, protect: true }, async () => {
      await queueSyncs();
    }),
    new Cron("30 4 * * *", { timezone: tz, protect: true }, async () => {
      await enqueue("recurring", {}, { dedupeKey: "recurring" });
    }),
    new Cron("0 9 * * *", { timezone: tz, protect: true }, async () => {
      await enqueue("reminders", {}, { dedupeKey: "reminders" });
    }),
    // Last month's report, once its late receipts have had a night to come in.
    new Cron("0 8 1 * *", { timezone: tz, protect: true }, async () => {
      const month = shiftMonth(todayIso(tz).slice(0, 7), -1);
      await enqueue("insights", { month, notify: true }, { dedupeKey: `insights:${month}`, maxAttempts: 6 });
    }),
    // After the 03:15 backup has had hours to finish; admins get one push a day while it's wrong.
    new Cron("15 9 * * *", { timezone: tz, protect: true }, async () => {
      if (!env.backupDir) return;
      const problem = backupProblem(await readBackupStatus());
      if (problem) await notifySystem("backup", "Backups need a look", problem, "/settings/system");
    }),
    new Cron("* * * * *", { timezone: tz, protect: true }, async () => {
      await setSetting("workerSeenAt", new Date().toISOString());
      await setSetting("aiStatus", await currentAiStatus());
    }),
  ];
  const imap = env.imap;
  if (imap) {
    // Forwarded receipts: check the intake mailbox every couple of minutes.
    const check = async () => {
      const r = await checkMailbox();
      if (r?.checked) log("email", r);
    };
    crons.push(new Cron("* * * * *", { timezone: tz, protect: true, interval: imap.pollSeconds }, check));
    void check();
  }
  await setSetting("workerSeenAt", new Date().toISOString()).catch(() => {});
  await setSetting("aiStatus", await currentAiStatus()).catch(() => {});

  const loops = Array.from({ length: slots }, (_, i) => slot(i + 1));

  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log("shutting down", { signal, running: running.size });
    for (const c of crons) c.stop();
    wakeAll();
    const timeout = new Promise((r) => setTimeout(r, SHUTDOWN_GRACE_MS));
    await Promise.race([Promise.allSettled([...running, ...loops]), timeout]);
    health.close();
    await unlisten().catch(() => {});
    await getPool()
      .end()
      .catch(() => {});
    log("bye");
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
