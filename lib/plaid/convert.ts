import { type AccountKind, bankKey, type ChargeKind, classify, cleanDescription } from "@/lib/bank/describe";
import type { PlaidTransaction } from "./client";

/** Turning what Plaid sends into charges, and working out what to do with the ones already here. Pure. */

export interface FeedRow {
  /** Which charge this is, for next time: "plaid|<id>". */
  mark: string;
  date: string;
  /** `date` is the day it was bought, not when it posted. */
  bought: boolean;
  posted: string;
  description: string;
  key: string;
  cents: number;
  kind: ChargeKind;
}

export const markOf = (transactionId: string) => `plaid|${transactionId}`;
export const isMark = (fingerprint: string) => fingerprint.startsWith("plaid|");

/** Null for what isn't final or can't be compared with a receipt: pending charges come again once they post, with their real amount. */
export function toCharge(t: PlaidTransaction, account: AccountKind): FeedRow | null {
  const cents = Math.round(t.amount * 100);
  if (t.pending || cents === 0 || (t.iso_currency_code && t.iso_currency_code !== "USD")) return null;
  const description = cleanDescription(t.original_description || t.name || "");
  return { mark: markOf(t.transaction_id), date: t.authorized_date ?? t.date, bought: Boolean(t.authorized_date), posted: t.date, description, key: bankKey(description), cents, kind: kindOf(description, cents, account, t.personal_finance_category?.primary) };
}

function kindOf(description: string, cents: number, account: AccountKind, category = ""): ChargeKind {
  const read = classify(description, cents, account);
  if (category === "BANK_FEES" && cents > 0) return "fee";
  // Whatever goes out on a card was bought with it. Only paying its bill is a transfer.
  if (account === "card" && cents > 0) return read;
  if (category === "LOAN_PAYMENTS") return "transfer";
  if (category === "TRANSFER_OUT" && cents > 0) return "transfer";
  // Money in: from a friend it may be a repayment, so it's never taken for a store's refund.
  if ((category === "TRANSFER_IN" || category === "INCOME") && cents < 0 && read === "refund") return "income";
  return read;
}

export interface Known {
  id: string;
  fingerprint: string;
  date: string;
  cents: number;
  key: string;
}

const DAY = 86_400_000;
/** A file and a feed can give the same charge two dates: bought and posted. */
const APART = 5;

/**
 * What changes for one account. A charge that's already here from a file, or
 * that the bank sent again under a new id, keeps its row and so its receipt.
 */
export function plan(known: readonly Known[], feed: readonly FeedRow[], removed: readonly string[], from: string): { update: { id: string; row: FeedRow }[]; add: FeedRow[]; drop: string[] } {
  const rows = [...new Map(feed.map((r) => [r.mark, r])).values()];
  const byMark = new Map(known.map((k) => [k.fingerprint, k]));
  const sent = new Set(rows.map((r) => r.mark));
  const going = new Map(removed.flatMap((mark) => (byMark.has(mark) && !sent.has(mark) ? [[mark, byMark.get(mark)!] as const] : [])));
  const free = [...known.filter((k) => !isMark(k.fingerprint)), ...going.values()];

  const update: { id: string; row: FeedRow }[] = [];
  const fresh: FeedRow[] = [];
  for (const row of rows) {
    const here = byMark.get(row.mark);
    if (here) update.push({ id: here.id, row });
    else fresh.push(row);
  }
  // Closest pairs first, so two coffees in one week don't swap.
  const pairs = fresh
    .flatMap((row) => free.filter((k) => k.cents === row.cents).map((k) => ({ row, k, days: Math.abs(Date.parse(k.date) - Date.parse(row.date)) / DAY })))
    .filter((p) => p.days <= APART)
    .sort((a, b) => Number(b.k.key === b.row.key) - Number(a.k.key === a.row.key) || a.days - b.days);
  const taken = new Set<string>();
  const placed = new Set<string>();
  for (const { row, k } of pairs) {
    if (taken.has(k.id) || placed.has(row.mark)) continue;
    taken.add(k.id);
    placed.add(row.mark);
    update.push({ id: k.id, row });
  }
  return {
    update,
    add: fresh.filter((r) => !placed.has(r.mark) && r.date >= from),
    drop: [...going.values()].filter((k) => !taken.has(k.id)).map((k) => k.id),
  };
}
