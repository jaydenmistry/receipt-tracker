import type { Job } from "@/lib/db/schema";
import type { JobType } from "@/lib/jobs";
import { runBudgetCheck } from "@/lib/budgets";
import { runInsights } from "@/lib/insights";
import { linkOldItems } from "@/lib/products/link";
import { runNotify } from "@/lib/notify";
import { runFind } from "@/lib/photo/find";
import { runBankSync } from "@/lib/plaid/sync";
import { runExtraction, type ExtractOutcome } from "@/lib/receipts/extract";
import { runRecurringDetection, runReminders, runReturnReminders } from "@/lib/scheduled";

export type Outcome = ExtractOutcome;
export type Handler = (job: Job) => Promise<Outcome>;

function str(v: unknown): string {
  if (typeof v !== "string" || !v) throw new Error("bad job payload");
  return v;
}

export const handlers: Record<JobType, Handler> = {
  extract: (job) => {
    const p = job.payload as Record<string, unknown>;
    return runExtraction(str(p.receiptId), { force: p.force === true, asReceipt: p.asReceipt === true, slip: p.slip === true, attempts: job.attempts, maxAttempts: job.maxAttempts });
  },
  find: async (job) => {
    await runFind(str((job.payload as Record<string, unknown>).splitId));
    return { kind: "done" };
  },
  "budget-check": async (job) => {
    const month = str((job.payload as Record<string, unknown>).month);
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("bad month");
    await runBudgetCheck(month);
    return { kind: "done" };
  },
  "bank-sync": (job) => runBankSync(str((job.payload as Record<string, unknown>).connectionId)),
  products: async () => {
    const { linked } = await linkOldItems();
    if (linked) console.log(JSON.stringify({ msg: "products linked", linked }));
    return { kind: "done" };
  },
  recurring: async () => {
    await runRecurringDetection();
    return { kind: "done" };
  },
  reminders: async () => {
    await runReminders();
    await runReturnReminders();
    return { kind: "done" };
  },
  notify: async (job) => {
    const r = await runNotify(job.payload);
    if (r.skipped) console.log(JSON.stringify({ msg: "notify skipped", id: String(job.id), reason: r.skipped }));
    return { kind: "done" };
  },
  insights: (job) => {
    const p = job.payload as Record<string, unknown>;
    const month = str(p.month);
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("bad month");
    return runInsights(month, { notify: p.notify === true, attempts: job.attempts, maxAttempts: job.maxAttempts });
  },
};
