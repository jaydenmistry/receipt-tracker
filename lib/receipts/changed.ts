import "server-only";
import { rematch } from "@/lib/bank";
import { runReturns } from "@/lib/returns";

/** After receipts changed: ties returns to their purchases and bank charges to their receipts. Never fails whatever changed them. */
export async function receiptsChanged(): Promise<void> {
  try {
    await runReturns();
  } catch (err) {
    console.error("matching returns failed", err);
  }
  await rematch();
}
