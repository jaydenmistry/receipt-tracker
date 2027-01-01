/**
 * What the worker does, for tests that run without one (and without Claude).
 * Started once by a test file (kit.ts: startWorker), it takes one job a line:
 *   ["paper", receipt id, what Claude would have read] | ["rematch"] | ["reminders"]
 */
import { createInterface } from "node:readline";
import type { ReturnPaper } from "@/lib/ai/schema";
import { rematch } from "@/lib/bank";
import { getPool } from "@/lib/db";
import { todayIso } from "@/lib/receipts/extract";
import { runReturnReminders } from "@/lib/scheduled";
import { filePaper } from "@/lib/send-backs";
import { paperFrom } from "@/lib/send-backs/paper";

const NOTHING: ReturnPaper = { kind: "slip", store: null, items: [], send_by: null, place: null, dropped_off_on: null, return_number: null, order_number: null, tracking_number: null, refund: null };

async function work([what, id, read]: [string, string?, object?]) {
  if (what === "paper") return void (await filePaper(id!, paperFrom({ ...NOTHING, ...read }, todayIso())));
  if (what === "rematch") return rematch();
  if (what === "reminders") return void (await runReturnReminders());
  throw new Error(`what is ${what}?`);
}

async function main() {
  for await (const line of createInterface({ input: process.stdin })) {
    console.log(
      await work(JSON.parse(line)).then(
        () => "done",
        (err) => String(err?.stack ?? err).replace(/\s+/g, " "),
      ),
    );
  }
  await getPool().end();
}
void main();
