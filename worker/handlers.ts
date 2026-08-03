import type { Job } from "@/lib/db/schema";
import type { JobType } from "@/lib/jobs";
import { runExtraction, type ExtractOutcome } from "@/lib/receipts/extract";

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
  // Filled in by later phases; until then these complete quietly.
  notify: done,
  "budget-check": done,
  recurring: done,
  insights: done,
};
