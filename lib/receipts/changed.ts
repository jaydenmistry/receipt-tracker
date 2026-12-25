import "server-only";
import { rematch } from "@/lib/bank";
import { runReturns } from "@/lib/returns";
import { followCards } from "@/lib/split";

/** Whatever changed is saved already, so this never fails it. The next change tries again. */
async function attempt(what: string, job: () => Promise<void>): Promise<void> {
  try {
    await job();
  } catch (err) {
    console.error(`${what} failed`, err);
  }
}

/** After receipts changed: ties returns to their purchases and bank charges to their receipts, and asks the card who paid. */
export async function receiptsChanged(): Promise<void> {
  await attempt("matching returns", runReturns);
  await cardsChanged();
}

/** After a card got a number, a holder or charges. */
export async function cardsChanged(): Promise<void> {
  await attempt("working out who paid", followCards);
  await rematch();
}
