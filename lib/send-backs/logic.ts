import { nameScore } from "@/lib/bank/describe";
import { relativeDays } from "@/lib/format";

/**
 * Something going back to a store, from its slip to the money. Pure and
 * client-safe: the pages, the reminders and the matching all ask here.
 */

export interface SentItem {
  /** In a few words: "Table protector pad". */
  name: string;
  /** As the slip has it, when that says more. */
  printed?: string | null;
  quantity: number;
}

export const OUTCOMES = ["refunded", "replaced", "kept", "given_up"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** Days after it was handed over: first asked about, and late. Amazon says a refund can take up to 30. */
export const ASK_AFTER = 14;
export const LATE_AFTER = 30;
/** Asked again this long after "not yet", or after they contacted the store. */
export const AGAIN_AFTER = 7;

export interface Progress {
  sendBy: string | null;
  droppedOn: string | null;
  asksWhich: boolean;
  outcome: string | null;
  quietUntil: string | null;
  contactedOn: string | null;
  againChargeId: string | null;
  againSettledAt: Date | null;
  maybeChargeId: string | null;
}

export type Stage = "to_drop" | "waiting" | "done";
export const stageOf = (x: Pick<Progress, "droppedOn" | "outcome">): Stage => (x.outcome ? "done" : x.droppedOn ? "waiting" : "to_drop");

/**
 * What someone has to say or do about it, if anything.
 * which: a drop-off receipt, and it isn't clear for what. overdue: the day to
 * send it by has passed. found: money from that store came in, and may be for
 * this. ask: has the refund come? late: time to contact the store. again: they
 * charged the same amount once more after giving it back.
 */
export type Asks = "which" | "overdue" | "found" | "ask" | "late" | "again";

export function asks(x: Progress, today: string): Asks | null {
  if (x.outcome) return x.outcome === "refunded" && x.againChargeId && !x.againSettledAt ? "again" : null;
  if (x.asksWhich) return "which";
  if (x.maybeChargeId) return "found";
  if (!x.droppedOn) return x.sendBy && x.sendBy < today ? "overdue" : null;
  if (x.quietUntil && x.quietUntil > today) return null;
  const waited = relativeDays(x.droppedOn, today);
  return waited >= LATE_AFTER ? "late" : waited >= ASK_AFTER ? "ask" : null;
}

const plus = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** "Not yet": quiet until it's late, or for a week if that's close or past. */
export function quietFrom(droppedOn: string, today: string): string {
  const [late, week] = [plus(droppedOn, LATE_AFTER), plus(today, AGAIN_AFTER)];
  return late > week ? late : week;
}

/** The reminder that's due, and a name for it, so it's sent once. */
export function reminderDue(x: Progress, today: string): { stage: string; about: "send" | "overdue" | "ask" | "late"; days: number } | null {
  const a = asks(x, today);
  if (a === "ask" || a === "late") {
    const days = relativeDays(x.droppedOn!, today);
    // Each "not yet" is followed by one more.
    return { stage: x.quietUntil ? `again:${x.quietUntil}` : a === "ask" ? "refund:14" : "refund:30", about: a, days };
  }
  if (stageOf(x) !== "to_drop" || !x.sendBy || a === "which") return null;
  const days = relativeDays(today, x.sendBy);
  if (days < 0) return { stage: "send:over", about: "overdue", days };
  return days <= 2 ? { stage: "send:2", about: "send", days } : days <= 7 ? { stage: "send:7", about: "send", days } : null;
}

/** What to call it: what's going back, or failing that where to. */
export function titleOf(x: { store: string | null; items: readonly SentItem[]; asksWhich?: boolean }): string {
  const [first, ...rest] = x.items;
  if (!first && x.asksWhich) return "Drop-off receipt";
  if (!first) return x.store ? `Return to ${x.store}` : "Return";
  return rest.length ? `${first.name} and ${rest.length} more` : first.name;
}

// ─── Papers ──────────────────────────────────────────────────────────────────

/** What a slip or a drop-off receipt says. */
export interface Paper {
  kind: "slip" | "drop_off";
  /** Who it goes back to. Not who takes it in. */
  store: string | null;
  items: SentItem[];
  sendBy: string | null;
  /** Where it's to be handed over, or was. */
  place: string | null;
  droppedOn: string | null;
  returnNumber: string | null;
  orderNumber: string | null;
  trackingNumber: string | null;
  cents: number | null;
}

export interface Known {
  id: string;
  store: string | null;
  items: readonly SentItem[];
  returnNumber: string | null;
  orderNumber: string | null;
  trackingNumber: string | null;
  droppedOn: string | null;
  asksWhich: boolean;
  /** Refunded, or kept after all. */
  over: boolean;
  /** It has a photo of its slip. */
  hasSlip: boolean;
}

const bare = (s: string | null) => s?.toUpperCase().replace(/[^A-Z0-9]/g, "") || null;
const sameNumber = (a: string | null, b: string | null) => bare(a) !== null && bare(a) === bare(b);

/** Words that say nothing about which thing it is. */
const FILLER = new Set(["and", "for", "the", "with", "from", "pack", "set", "size", "item", "items", "new"]);
const words = (items: readonly SentItem[]) => items.map((i) => new Set(`${i.name} ${i.printed ?? ""}`.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !FILLER.has(w))));

/** Whether both papers name one of the same things. Shops shorten names, so most of the shorter one is enough. */
export function sameThing(a: readonly SentItem[], b: readonly SentItem[]): boolean {
  const [x, y] = [words(a), words(b)];
  return x.some((p) =>
    y.some((q) => {
      const least = Math.min(p.size, q.size);
      const both = [...p].filter((w) => q.has(w)).length;
      return least > 0 && both >= Math.min(2, least) && both / least >= 0.6;
    }),
  );
}

const SURE_NAME = 0.75;
/** "Amazon" and "Amazon.com". */
export const sameStore = (a: string, b: string): boolean => Math.max(nameScore(a, b), nameScore(b, a)) >= SURE_NAME;

/**
 * Which returns a paper is about. `sure`: these. `maybe`: one or more of
 * these, and somebody has to say. Neither: a return we don't have yet.
 */
export function aboutWhich(paper: Paper, known: readonly Known[]): { sure: string[]; maybe: string[] } {
  const ids = (list: readonly Known[]) => list.map((x) => x.id);
  const none = { sure: [], maybe: [] };
  const numbered = known.filter((x) => sameNumber(x.returnNumber, paper.returnNumber) || sameNumber(x.trackingNumber, paper.trackingNumber));
  const fits = known.filter((x) => !x.over && !x.asksWhich && (x.store === null || paper.store === null || sameStore(x.store, paper.store)));
  if (numbered.length) {
    // One receipt from the counter can have the number of one return, and the things of two.
    const rest = paper.kind === "slip" ? [] : paper.items.filter((i) => !numbered.some((x) => sameThing(x.items, [i])));
    return { sure: ids([...numbered, ...fits.filter((x) => !x.droppedOn && !numbered.includes(x) && sameThing(x.items, rest))]), maybe: [] };
  }
  // Another number is another return, whatever's in it.
  const open = fits.filter((x) => !(bare(x.returnNumber) && bare(paper.returnNumber)));
  const alike = open.filter((x) => sameNumber(x.orderNumber, paper.orderNumber) || sameThing(x.items, paper.items));

  if (paper.kind === "slip") {
    // The slip of something that was typed in, or whose drop-off receipt came first.
    const without = alike.filter((x) => !x.hasSlip);
    return without.length === 1 ? { sure: ids(without), maybe: [] } : none;
  }
  const toDrop = open.filter((x) => !x.droppedOn);
  const named = alike.filter((x) => !x.droppedOn);
  if (named.length) return { sure: ids(named), maybe: [] };
  // It says what's in it, and that's none of these.
  if (paper.items.length > 0 && toDrop.every((x) => x.items.length > 0)) return none;
  return toDrop.length === 1 ? { sure: ids(toDrop), maybe: [] } : { sure: [], maybe: ids(toDrop) };
}

// ─── Money ───────────────────────────────────────────────────────────────────

export interface Waiting {
  id: string;
  store: string | null;
  expectedCents: number | null;
  droppedOn: string | null;
  addedOn: string;
  addedById: string | null;
  /** Refunds someone said are for something else. */
  not: readonly string[];
}

/** Money on a card: a refund or a purchase, above zero either way. */
export interface OnCard {
  id: string;
  /** As the bank words it. */
  description: string;
  /** The store it's known to mean. */
  store: string | null;
  cents: number;
  date: string;
  /** Fine to use for anyone's return: everyone sees that card, or it's only here to notice refunds. */
  shared: boolean;
  /** Whose account it is: good for their own returns either way. */
  ownerId: string | null;
  /** There's a receipt for it, so it isn't a mystery. */
  explained?: boolean;
}

export const fromStore = (c: Pick<OnCard, "description" | "store">, store: string): boolean => Math.max(nameScore(c.description, store), c.store ? nameScore(c.store, store) : 0) >= SURE_NAME;

/** A private account is only looked at for what its owner sent back. */
const mayUse = (c: OnCard, x: Pick<Waiting, "addedById">) => c.shared || (c.ownerId !== null && c.ownerId === x.addedById);

/** Refunds that could be for this: the same store, and not from before it went. A store can refund as soon as it's scanned, and a bank can date that a day early. */
export const refundsFor = (x: Waiting, refunds: readonly OnCard[]): OnCard[] => (x.store === null ? [] : refunds.filter((c) => !x.not.includes(c.id) && mayUse(c, x) && c.date >= plus(x.droppedOn ?? x.addedOn, -1) && fromStore(c, x.store!)));

/** Up to this many refunds are added up: a store may give each thing back on its own. */
const MOST_PARTS = 3;

function addUp(list: readonly OnCard[], cents: number, most = MOST_PARTS): OnCard[] | null {
  for (const [i, c] of list.entries()) {
    if (c.cents === cents) return [c];
    if (most > 1 && c.cents < cents) {
      const rest = addUp(list.slice(i + 1), cents - c.cents, most - 1);
      if (rest) return [c, ...rest];
    }
  }
  return null;
}

/** The refunds that are certainly for something: the store and the amount both fit. What went first gets its money first. */
export function matchRefunds(waiting: readonly Waiting[], refunds: readonly OnCard[]): Map<string, OnCard[]> {
  const out = new Map<string, OnCard[]>();
  const used = new Set<string>();
  const queue = waiting.filter((x) => x.expectedCents !== null && x.expectedCents > 0).sort((a, b) => (a.droppedOn ?? "9999").localeCompare(b.droppedOn ?? "9999") || a.addedOn.localeCompare(b.addedOn));
  // Whole amounts before sums, so a part is never taken from the return it's all of.
  for (const parts of [1, MOST_PARTS])
    for (const x of queue) {
      if (out.has(x.id)) continue;
      const left = refundsFor(x, refunds).filter((c) => !used.has(c.id)).sort((a, b) => a.date.localeCompare(b.date));
      const found = addUp(left, x.expectedCents!, parts);
      if (!found) continue;
      out.set(x.id, found);
      for (const c of found) used.add(c.id);
    }
  return out;
}

/**
 * A refund that may well be for something, for when that can't be certain:
 * nobody said how much it should be, or it's less. Asking right away beats
 * waiting two weeks. Each is offered to one return, what went first. Not from
 * private accounts: everybody at home gets to hear about it.
 */
export function likelyRefunds(waiting: readonly Waiting[], refunds: readonly OnCard[]): Map<string, OnCard> {
  const out = new Map<string, OnCard>();
  const used = new Set<string>();
  for (const x of waiting.filter((y) => y.droppedOn).sort((a, b) => a.droppedOn!.localeCompare(b.droppedOn!) || a.addedOn.localeCompare(b.addedOn))) {
    const near = (c: OnCard) => !x.expectedCents || (c.cents < x.expectedCents && c.cents * 2 >= x.expectedCents);
    const [found] = refundsFor(x, refunds)
      .filter((c) => c.shared && !c.explained && !used.has(c.id) && near(c))
      .sort((a, b) => a.date.localeCompare(b.date));
    if (!found) continue;
    out.set(x.id, found);
    used.add(found.id);
  }
  return out;
}

/** Amazon can take an early refund back if the thing never reaches them. */
export const WATCHED_DAYS = 60;

/** The same amount charged again by the store that gave it back. Not one they charge all the time, like a subscription. */
export function chargedAgain(x: { store: string | null; refundedCents: number | null; refundedOn: string; chargeId: string | null; addedById: string | null }, purchases: readonly OnCard[]): OnCard | null {
  if (x.store === null || !x.refundedCents) return null;
  const same = purchases.filter((c) => c.id !== x.chargeId && c.cents === x.refundedCents && mayUse(c, x) && fromStore(c, x.store!));
  const before = same.filter((c) => c.date <= x.refundedOn && c.date >= plus(x.refundedOn, -120));
  // One of those is what was given back, unless they said which charge that was.
  if (before.length > (x.chargeId ? 0 : 1)) return null;
  return same.filter((c) => c.date > x.refundedOn && c.date <= plus(x.refundedOn, WATCHED_DAYS)).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}

/** Someone's wages can come from the store that owes them a refund. */
export const WAGES = "payroll|salary|wages|paycheck|dir(ect)? ?dep";

/**
 * From an account that's only here to notice refunds: money a store gave back,
 * and a charge that takes it away again. Nothing else is kept.
 */
export function keptForReturns(row: { kind: string; description: string; cents: number; date: string }, returns: readonly { store: string | null; refundedCents: number | null; refundedOn: string | null }[]): boolean {
  const from = (store: string | null) => store !== null && fromStore({ description: row.description, store: null }, store);
  if (new RegExp(WAGES, "i").test(row.description)) return false;
  // A checking account doesn't always call it a refund. Then it has to be from a store that owes one.
  if (row.cents < 0) return row.kind === "refund" || (row.kind === "income" && returns.some((x) => from(x.store)));
  return row.kind === "purchase" && returns.some((x) => x.refundedOn !== null && x.refundedCents === row.cents && row.date > x.refundedOn && row.date <= plus(x.refundedOn, WATCHED_DAYS) && from(x.store));
}
