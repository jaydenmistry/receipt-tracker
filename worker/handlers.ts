import type { Job } from "@/lib/db/schema";
import type { JobType } from "@/lib/jobs";
import { runBudgetCheck } from "@/lib/budgets";
import { runNotify } from "@/lib/notify";
import { runExtraction, type ExtractOutcome } from "@/lib/receipts/extract";
import { runRecurringDetection, runReminders } from "@/lib/scheduled";

export type Outcome = ExtractOutcome;
export type Handler = (job: Job) => Promise<Outcome>;

const done = async (): Promise<Outcome> => ({ kind: "done" });

function str(v: unknown): string {
  if (typeof v !== "string" || !v) throw new Error("bad job payload");
  return v;
}

export const handlers: Record<JobType, Handler> = {
  extract: (job) => {
    const p = job.payload as Record<string, unknown>;
    return runExtraction(str(p.receiptId), { force: p.force === true, attempts: job.attempts, maxAttempts: job.maxAttempts });
  },
  "budget-check": async (job) => {
    const month = str((job.payload as Record<string, unknown>).month);
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("bad month");
    await runBudgetCheck(month);
    return { kind: "done" };
  },
  recurring: async () => {
    await runRecurringDetection();
    return { kind: "done" };
  },
  reminders: async () => {
    await runReminders();
    return { kind: "done" };
  },
  notify: async (job) => {
    const r = await runNotify(job.payload);
    if (r.skipped) console.log(JSON.stringify({ msg: "notify skipped", id: String(job.id), reason: r.skipped }));
    return { kind: "done" };
  },
  // Filled in by phase 5; until then it completes quietly.
  insights: done,
};
