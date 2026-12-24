import { nameKey, parseSize, stripSize, wordingKey } from "@/lib/products/match";

/**
 * Which purchase a return came from. Pure.
 *
 * Stores print a return the way they printed the sale, so the same wording is
 * the best sign, then the price, and the date the receipt says it was bought.
 */

export interface GivenBack {
  id: string;
  description: string;
  name: string | null;
  /** What came back for it, above zero. */
  cents: number;
  quantity: number;
}

export interface Bought {
  id: string;
  description: string;
  name: string | null;
  cents: number;
  /** How many were bought. */
  quantity: number;
  /** How many of them haven't been given back yet. */
  left: number;
}

export interface Return {
  date: string;
  last4: string | null;
  /** When it was bought, if the receipt says. */
  originalDate: string | null;
  /** The money that came back. */
  cents: number;
  lines: GivenBack[];
}

export interface Purchase {
  id: string;
  date: string;
  last4: string | null;
  cents: number;
  lines: Bought[];
}

export interface Fit {
  purchaseId: string;
  score: number;
  /** Return line → the line it gives back. */
  lines: Map<string, string>;
}

/** How long after buying something it can still come back. */
export const WINDOW_DAYS = 400;
/** Offered at most this many when it isn't clear. */
export const MAX_OFFERS = 3;

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w)));
/** Item numbers and barcodes. */
const codes = (s: string): string[] => s.match(/\d{6,}/g) ?? [];

/** "RETURN  JEANS" is about jeans, and "RETURNED ITEM" about nothing in particular. */
const bare = (s: string) => s.replace(/^\W*(rtn|return(ed)?|refund(ed)?)\b[\s:*-]*/i, "");

/** Whether two lines name the same thing, 0 to 1. Null: the return doesn't say what it was. */
function sameThing(back: Pick<GivenBack, "description" | "name">, b: Pick<Bought, "description" | "name">): number | null {
  const named = back.name && bare(back.name);
  const a = { description: bare(back.description), name: named && wordingKey(named) ? named : null };
  const theirs = codes(b.description);
  if (codes(a.description).some((c) => theirs.includes(c))) return 1;
  const wa = wordingKey(a.description);
  if (wa && wa === wordingKey(b.description)) return 1;
  const key = (n: string) => nameKey(stripSize(n), parseSize(n));
  if (a.name && b.name && key(a.name) === key(b.name)) return 0.95;
  if (!wa && !a.name) return null;
  const x = words(`${a.description} ${a.name ?? ""}`);
  const y = words(`${b.description} ${b.name ?? ""}`);
  if (x.size === 0 || y.size === 0) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  const dice = (2 * both) / (x.size + y.size);
  return dice >= 0.4 ? 0.5 + dice * 0.4 : 0;
}

function lineScore(a: GivenBack, b: Bought): number {
  const back = a.cents / a.quantity;
  const paid = b.cents / b.quantity;
  // Back for less than it cost: it was on sale by then. For more: probably another one.
  const price = Math.abs(back - paid) <= 1 ? 1 : back < paid && back >= paid * 0.4 ? 0.6 : 0;
  const same = sameThing(a, b);
  const score = same === null ? price * 0.6 : same === 0 ? (price === 1 ? 0.35 : 0) : same * 0.75 + price * 0.25;
  return a.quantity > b.left ? score / 2 : score;
}

function fit(r: Return, p: Purchase): Fit {
  const pairs = r.lines.flatMap((a) => p.lines.filter((b) => b.left > 0).map((b) => ({ a, b, s: lineScore(a, b) }))).filter((x) => x.s >= 0.3).sort((x, y) => y.s - x.s);
  const lines = new Map<string, string>();
  const used = new Set<string>();
  const back = r.lines.reduce((s, l) => s + l.cents, 0);
  let covered = 0;
  for (const { a, b, s } of pairs) {
    if (lines.has(a.id) || used.has(b.id)) continue;
    lines.set(a.id, b.id);
    used.add(b.id);
    covered += back > 0 ? (s * a.cents) / back : 0;
  }
  // Nothing itemized: all there is to go by is the amount.
  if (r.lines.length === 0 && r.cents > 0 && r.cents === p.cents) covered = 0.6;
  const off = r.originalDate === null ? null : Math.abs(days(p.date, r.originalDate));
  // An online order is dated by when it was placed or when it shipped.
  const when = off === null ? 0 : off === 0 ? 0.5 : off <= 3 ? 0.1 : -0.4;
  const card = r.last4 !== null && r.last4 === p.last4 ? 0.1 : 0;
  return { purchaseId: p.id, score: covered + when + card - (days(p.date, r.date) / WINDOW_DAYS) * 0.05, lines };
}

/**
 * `sure`: linked without asking. `maybe`: worth asking about, best first. Both
 * empty: the purchase isn't here, which is fine, the return stands on its own.
 */
export function findPurchase(r: Return, purchases: readonly Purchase[]): { sure: Fit | null; maybe: Fit[] } {
  const fits = purchases
    .filter((p) => days(p.date, r.date) >= 0 && days(p.date, r.date) <= WINDOW_DAYS)
    .map((p) => fit(r, p))
    .filter((f) => f.score >= 0.45)
    .sort((a, b) => b.score - a.score);
  const [best, next] = fits;
  if (!best) return { sure: null, maybe: [] };
  // The same thing bought twice is as likely to be either one.
  if (best.score >= 0.8 && (!next || best.score - next.score >= 0.15)) return { sure: best, maybe: [] };
  return { sure: null, maybe: fits.slice(0, MAX_OFFERS) };
}

/** Which of a chosen purchase's lines came back. */
export const linesOf = (r: Return, p: Purchase): Map<string, string> => fit(r, p).lines;
