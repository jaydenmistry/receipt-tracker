/**
 * What the worker does, for tests that run without one (and without Claude).
 * Started once by a test file (kit.ts: startWorker), it takes one job a line:
 *   ["paper", receipt id, what Claude would have read] | ["rematch"] | ["reminders"] | ["bank-sync"]
 * and answers each with one: {"ok": true, "said": what came of it} or what went wrong.
 */
import { createInterface } from "node:readline";
import type { ReturnPaper } from "@/lib/ai/schema";
import { rematch } from "@/lib/bank";
import { db, getPool, schema } from "@/lib/db";
import { runBankSync } from "@/lib/plaid/sync";
import { todayIso } from "@/lib/receipts/extract";
import { runReturnReminders } from "@/lib/scheduled";
import { filePaper } from "@/lib/send-backs";
import { paperFrom } from "@/lib/send-backs/paper";

const NOTHING: ReturnPaper = { kind: "slip", store: null, items: [], send_by: null, place: null, dropped_off_on: null, return_number: null, order_number: null, tracking_number: null, refund: null };

async function work([what, id, read]: [string, string?, object?]): Promise<string> {
  if (what === "paper") await filePaper(id!, paperFrom({ ...NOTHING, ...read }, todayIso()));
  else if (what === "rematch") await rematch();
  else if (what === "reminders") await runReturnReminders();
  else if (what === "bank-sync") {
    const said: string[] = [];
    for (const c of await db.select().from(schema.bankConnections)) {
      const r = await runBankSync(c.id);
      said.push(`${c.bank}: ${r.kind}${r.kind === "retry" ? ` (${r.error})` : r.kind === "defer" ? ` (${r.reason})` : ""}`);
    }
    return said.join("\n");
  } else throw new Error(`what is ${what}?`);
  return "";
}

async function main() {
  for await (const line of createInterface({ input: process.stdin })) {
    const answer = await work(JSON.parse(line)).then(
      (said) => ({ ok: true, said }),
      (err) => ({ ok: false, said: String(err?.stack ?? err) }),
    );
    process.stdout.write(`${JSON.stringify(answer)}\n`);
  }
  await getPool().end();
}
void main();
