import type { Who } from "./shares";

/**
 * Who owes whom. Pure: worked out from receipts and payments each time, never
 * saved, so it can't drift. Debts are netted between two sides and never
 * passed along through a third.
 */

/** Someone who settles up: a person, or people who pay together (`g:<group id>`). */
export type Party = string;

export interface Entry {
  id: string;
  kind: "receipt" | "payment";
  /** When it was written down: the order things are settled in. */
  at: number;
  /** The day it's about. */
  date: string;
  /** Who is owed because of it: whoever paid. For a payment, whoever sent the money. */
  paidBy: Who;
  /** Whoever it was for. For a payment, whoever got the money. */
  forWho: Who;
  cents: number;
}

export interface Line<E extends Entry = Entry> {
  entry: E;
  /** What it adds to what `b` owes `a`. */
  cents: number;
}

export interface Ledger<E extends Entry = Entry> {
  a: Party;
  b: Party;
  /** What `b` owes `a`; negative the other way round. */
  net: number;
  /** Oldest first. */
  lines: Line<E>[];
}

export const pairOf = (x: Party, y: Party): string => (x < y ? `${x}~${y}` : `${y}~${x}`);

export function ledgers<E extends Entry>(entries: E[], partyOf: (who: Who) => Party): Map<string, Ledger<E>> {
  const out = new Map<string, Ledger<E>>();
  for (const e of [...entries].sort((x, y) => x.at - y.at || x.id.localeCompare(y.id))) {
    const from = partyOf(e.paidBy);
    const to = partyOf(e.forWho);
    if (from === to || e.cents === 0) continue;
    const key = pairOf(from, to);
    let l = out.get(key);
    if (!l) out.set(key, (l = { a: from < to ? from : to, b: from < to ? to : from, net: 0, lines: [] }));
    const cents = from === l.a ? e.cents : -e.cents;
    // One receipt can be for two people who pay together: one line.
    const last = l.lines.at(-1);
    if (last && last.entry.id === e.id && last.entry.kind === e.kind) last.cents += cents;
    else l.lines.push({ entry: e, cents });
    l.net += cents;
  }
  return out;
}

/** The same ledger seen from one side: positive is what the other side owes `me`. */
export function facing<E extends Entry>(l: Ledger<E>, me: Party): { other: Party; net: number; lines: Line<E>[] } {
  return l.a === me ? { other: l.b, net: l.net, lines: l.lines } : { other: l.a, net: -l.net || 0, lines: l.lines.map((x) => ({ ...x, cents: -x.cents || 0 })) };
}

/** Everything since the two were last even, and what came before. */
export function sinceEven<E extends Entry>(lines: Line<E>[]): { open: Line<E>[]; settled: Line<E>[] } {
  let sum = 0;
  let from = 0;
  lines.forEach((l, i) => {
    sum += l.cents;
    if (sum === 0) from = i + 1;
  });
  return { open: lines.slice(from), settled: lines.slice(0, from) };
}

// ─── Repayments seen on a bank account ───────────────────────────────────────

export interface Incoming {
  id: string;
  date: string;
  /** How much came in. */
  cents: number;
  description: string;
}

export interface Owing {
  party: Party;
  /** Everyone it might come from: "Dana Rivera". */
  names: string[];
  net: number;
  /** Amounts of the open lines, for someone paying back one thing. */
  open: { cents: number; date: string }[];
}

const APP = /\b(zelle|venmo|cash ?app|apple cash|paypal)\b/i;
const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3);

/** 0 none, 1 a first or last name, 2 the full name. */
function named(description: string, name: string): number {
  const said = new Set(words(description));
  const own = words(name);
  if (own.length === 0) return 0;
  const hits = own.filter((w) => said.has(w)).length;
  return hits === own.length && hits > 1 ? 2 : hits > 0 ? 1 : 0;
}

/** Which incoming payments look like someone paying back. Only ever a question. */
export function guessRepayments(incoming: Incoming[], owing: Owing[]): { chargeId: string; party: Party }[] {
  const out: { chargeId: string; party: Party }[] = [];
  const taken = new Set<Party>();
  for (const c of [...incoming].sort((x, y) => y.date.localeCompare(x.date))) {
    let best: { party: Party; score: number } | null = null;
    let tied = false;
    const byName = owing.some((o) => o.names.some((n) => named(c.description, n) > 0));
    for (const o of owing) {
      if (o.net <= 0 || taken.has(o.party) || o.open.every((l) => l.date > c.date)) continue;
      const name = Math.max(0, ...o.names.map((n) => named(c.description, n)));
      const all = c.cents === o.net;
      const one = o.open.some((l) => l.cents === c.cents && l.date <= c.date);
      // It names someone else who owes: not this one.
      if (name === 0 && byName) continue;
      if (name === 0 && !(APP.test(c.description) && (all || one))) continue;
      const score = name * 4 + (all ? 2 : one ? 1 : 0);
      if (best && score === best.score) tied = true;
      if (!best || score > best.score) [best, tied] = [{ party: o.party, score }, false];
    }
    if (!best || tied) continue;
    taken.add(best.party);
    out.push({ chargeId: c.id, party: best.party });
  }
  return out;
}
