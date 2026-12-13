import { nameScore } from "@/lib/bank/describe";
import { relativeDays } from "@/lib/format";

/**
 * Deciding which receipt a bank charge belongs to. Pure: the caller loads and
 * saves. One clear answer is matched by itself; anything less is a suggestion.
 */

export interface MatchCharge {
  id: string;
  accountId: string;
  date: string;
  /** `date` is the day it was bought, not when it posted. */
  bought: boolean;
  cents: number;
  description: string;
  /** Numbers this card is known by; a phone's wallet prints a different one. */
  last4s: string[];
  /** The store this wording was matched to before. */
  merchantId: string | null;
}

export interface MatchReceipt {
  id: string;
  date: string;
  /** What's left to match: the total, less any charges already matched to part of it. */
  cents: number;
  merchantId: string | null;
  merchantName: string | null;
  last4: string | null;
  paymentMethod: string | null;
  /** The tip on the receipt, if it has one. */
  tipCents: number | null;
  /** Part of it was charged already; the rest can take as long as an order shipped in parts. */
  started?: boolean;
}

export interface Proposal {
  chargeId: string;
  receiptId: string;
  state: "auto" | "suggested";
  /** One of several charges that add up to the receipt. */
  part: boolean;
}

/** A charge can show up this many days after the purchase, or a day before (time zones). */
export const LATEST = 5;
const EARLIEST = -1;
/** An order charged as it ships takes longer. */
const LATEST_PART = 14;
/** A tip can add this much to the printed total. */
export const MAX_TIP = 0.35;
const SURE_NAME = 0.75;
/** A second candidate closer than this makes the first a guess. */
const MARGIN = 0.08;

interface Pair {
  charge: MatchCharge;
  receipt: MatchReceipt;
  score: number;
  name: number;
  sure: boolean;
}

export function storeScore(c: Pick<MatchCharge, "merchantId" | "description">, r: Pick<MatchReceipt, "merchantId" | "merchantName">): number {
  if (c.merchantId && c.merchantId === r.merchantId) return 1;
  const s = r.merchantName ? nameScore(c.description, r.merchantName) : 0;
  // It's known to be another store.
  return c.merchantId && r.merchantId ? Math.min(s, 0.5) : s;
}

function dayScore(days: number, bought: boolean): number {
  if (days === 0) return 0.15;
  if (days < 0) return 0.03;
  return (bought ? 0.06 : 0.13) - days * 0.02;
}

function pair(c: MatchCharge, r: MatchReceipt, cards: ReadonlySet<string>): Pair | null {
  const days = relativeDays(r.date, c.date);
  if (days < EARLIEST || days > (r.started ? LATEST_PART : LATEST)) return null;
  if (r.paymentMethod === "cash" || r.paymentMethod === "gift_card") return null;
  const sameCard = r.last4 !== null && c.last4s.includes(r.last4);
  // Paid with a different card we know about.
  if (r.last4 && !sameCard && cards.has(r.last4)) return null;
  const name = storeScore(c, r);
  const extra = c.cents - r.cents;
  const exact = extra === 0;
  // A tip written in after the receipt printed.
  const tip = r.cents > 0 && !r.tipCents && extra > 0 && extra <= r.cents * MAX_TIP && (name >= SURE_NAME || (sameCard && name >= 0.5));
  if (!exact && !tip) return null;
  const score = (exact ? 0.45 : 0.2) + name * 0.3 + dayScore(days, c.bought) + (sameCard ? 0.1 : 0);
  // A wallet number we haven't been told about isn't held against it.
  const sure = exact && (name >= SURE_NAME || (sameCard && days >= 0 && days <= 1 && name > 0));
  if (days > LATEST && name < SURE_NAME) return null;
  // The amount alone says little: several stores can charge the same on the same days.
  if (name === 0 && !sameCard && days > 3) return null;
  return { charge: c, receipt: r, score, name, sure };
}

/** The same amount at the same store: whichever charge gets whichever receipt is right enough. */
const alikeReceipts = (a: MatchReceipt, b: MatchReceipt) => a.cents === b.cents && a.date === b.date && a.merchantId !== null && a.merchantId === b.merchantId;
const alikeCharges = (a: MatchCharge, b: MatchCharge) => a.cents === b.cents && a.date === b.date && a.accountId === b.accountId && a.description === b.description;

export const pairKey = (chargeId: string, receiptId: string) => `${chargeId} ${receiptId}`;

/**
 * `refused` holds pairs someone said no to. `cards` is every number that
 * belongs to a known card.
 */
export function matchCharges(charges: MatchCharge[], receipts: MatchReceipt[], opts: { refused?: ReadonlySet<string>; cards?: ReadonlySet<string> } = {}): Proposal[] {
  const refused = opts.refused ?? new Set<string>();
  const cards = opts.cards ?? new Set<string>();
  const byDate = new Map<string, MatchReceipt[]>();
  for (const r of receipts) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);

  const pairs: Pair[] = [];
  for (const c of charges) {
    for (let d = EARLIEST; d <= LATEST_PART; d++) {
      for (const r of byDate.get(shift(c.date, -d)) ?? []) {
        if (refused.has(pairKey(c.id, r.id))) continue;
        const p = pair(c, r, cards);
        if (p) pairs.push(p);
      }
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  const ofCharge = new Map<string, Pair[]>();
  const ofReceipt = new Map<string, Pair[]>();
  for (const p of pairs) {
    ofCharge.set(p.charge.id, [...(ofCharge.get(p.charge.id) ?? []), p]);
    ofReceipt.set(p.receipt.id, [...(ofReceipt.get(p.receipt.id) ?? []), p]);
  }

  const out: Proposal[] = [];
  const usedCharges = new Set<string>();
  const usedReceipts = new Set<string>();
  const take = (p: Pair, state: Proposal["state"]) => {
    out.push({ chargeId: p.charge.id, receiptId: p.receipt.id, state, part: false });
    usedCharges.add(p.charge.id);
    usedReceipts.add(p.receipt.id);
  };
  // Sure ones first, so a guess never takes a receipt from a clear match.
  for (const p of pairs) {
    if (!p.sure || usedCharges.has(p.charge.id) || usedReceipts.has(p.receipt.id)) continue;
    const rivals =
      ofCharge.get(p.charge.id)!.some((q) => q !== p && !usedReceipts.has(q.receipt.id) && p.score - q.score < MARGIN && !alikeReceipts(p.receipt, q.receipt)) ||
      ofReceipt.get(p.receipt.id)!.some((q) => q !== p && !usedCharges.has(q.charge.id) && p.score - q.score < MARGIN && !alikeCharges(p.charge, q.charge));
    if (!rivals) take(p, "auto");
  }
  for (const p of pairs) if (!usedCharges.has(p.charge.id) && !usedReceipts.has(p.receipt.id)) take(p, "suggested");

  // An order charged as it ships: two or three charges at one store that add up.
  for (const r of receipts) {
    if (usedReceipts.has(r.id) || r.cents <= 0) continue;
    const parts = charges
      .filter((c) => !usedCharges.has(c.id) && c.cents > 0 && c.cents < r.cents && !refused.has(pairKey(c.id, r.id)) && inRange(relativeDays(r.date, c.date), EARLIEST, LATEST_PART) && storeScore(c, r) >= SURE_NAME)
      .slice(0, 14);
    const found = addUp(parts, r.cents);
    for (const c of found ?? []) {
      out.push({ chargeId: c.id, receiptId: r.id, state: "suggested", part: true });
      usedCharges.add(c.id);
    }
  }
  return out;
}

const inRange = (n: number, lo: number, hi: number) => n >= lo && n <= hi;

function shift(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Two or three charges on one account that make up `cents`. */
function addUp(parts: MatchCharge[], cents: number): MatchCharge[] | null {
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i]!;
      const b = parts[j]!;
      if (a.accountId !== b.accountId) continue;
      if (a.cents + b.cents === cents) return [a, b];
      for (let k = j + 1; k < parts.length; k++) {
        const c = parts[k]!;
        if (c.accountId === a.accountId && a.cents + b.cents + c.cents === cents) return [a, b, c];
      }
    }
  return null;
}
