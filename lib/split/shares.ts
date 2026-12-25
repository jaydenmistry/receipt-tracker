/**
 * Who a receipt is for, and how much of it. Pure and client-safe.
 *
 * Shares are worked out from the receipt every time, never saved as amounts
 * (except the ones someone typed), so correcting a total corrects them too.
 */

/** A person: `u:<user id>`, or `c:<contact id>` for someone without an account. */
export type Who = string;
export const userWho = (id: string): Who => `u:${id}`;
export const contactWho = (id: string): Who => `c:${id}`;
export const whoId = (who: Who): string => who.slice(2);
export const isContact = (who: Who): boolean => who.startsWith("c:");

/** What to call people in a tight space: first names, or whole names where a first name isn't enough to tell two apart. */
export function shortNames(names: string[]): string[] {
  const first = (n: string) => n.trim().split(/\s+/)[0]!;
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  return names.map((n, i) => (names.some((o, j) => j !== i && same(first(o), first(n))) ? n.trim() : first(n)));
}

/** How many people a receipt can be for. A limit for bad input, well above any household. */
export const MOST_PEOPLE = 60;

export const SPLIT_MODES = ["even", "amount", "item"] as const;
export type SplitMode = (typeof SPLIT_MODES)[number];

/** One person's part of a receipt. */
export interface Share {
  who: Who;
  /** Only counts for amounts typed in. */
  cents: number | null;
  /** Who pays for this part in the end, if that's someone else, evenly between them: a student's parents, say. */
  coveredBy?: Who[];
}

export interface SplitLine {
  cents: number;
  /** Who this line is for. Nobody: not decided yet. */
  who: Who[];
}

export interface SplitInput {
  total: number;
  payer: Who;
  mode: SplitMode;
  /** In order. */
  people: Share[];
  /** The receipt's lines; only looked at when splitting by item. */
  lines: SplitLine[];
}

export interface Shares {
  /** Whose part is how much, covered by someone or not. Always adds up to the total. */
  parts: Map<Who, number>;
  /** It doesn't fit the receipt any more (the total or the items changed): someone should look. */
  off: boolean;
}

/** Split `total` across weights so the parts are integers that add up exactly (largest remainder). */
export function splitProportionally(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0) return [];
  if (sum <= 0) return weights.map((_, i) => (i === 0 ? total : 0));
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const raw = weights.map((w) => (abs * w) / sum);
  const floors = raw.map(Math.floor);
  let left = abs - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    floors[i]! += 1;
    left -= 1;
  }
  return floors.map((f) => f * sign);
}

/**
 * What a line weighs. Coupon and discount lines weigh nothing: like tax and
 * tip, they follow everyone's items in proportion. On a refund it's the
 * negative lines that count.
 */
export const lineWeight = (cents: number, total: number): number => Math.max(0, total < 0 ? -cents : cents);

export function shareOut(x: SplitInput): Shares {
  // The payer goes first, so an odd cent is theirs rather than something to pay back.
  const people = [...x.people].sort((a, b) => Number(b.who === x.payer) - Number(a.who === x.payer));
  const parts = new Map<Who, number>(people.map((p) => [p.who, 0]));
  const add = (who: Who, cents: number) => parts.set(who, (parts.get(who) ?? 0) + cents);

  if (x.mode === "even") {
    splitProportionally(x.total, people.map(() => 1)).forEach((c, i) => add(people[i]!.who, c));
    return { parts, off: people.length === 0 };
  }

  if (x.mode === "amount") {
    const typed = people.map((p) => p.cents ?? 0);
    const sum = typed.reduce((a, b) => a + b, 0);
    const rest = x.total - sum;
    // What's over falls to the payer: nobody owes more than was agreed. Too little to go round: everyone's shrinks.
    const fits = rest === 0 || rest > 0 === x.total > 0;
    (fits ? typed : splitProportionally(x.total, typed.map(Math.abs))).forEach((c, i) => add(people[i]!.who, c));
    if (fits && rest !== 0) add(x.payer, rest);
    return { parts, off: rest !== 0 };
  }

  const weights = new Map<Who, number>(people.map((p) => [p.who, 0]));
  let off = false;
  for (const line of x.lines) {
    const w = lineWeight(line.cents, x.total);
    if (w === 0) continue;
    if (line.who.length === 0) off = true;
    const who = line.who.length ? line.who : [x.payer];
    for (const p of who) weights.set(p, (weights.get(p) ?? 0) + w / who.length);
  }
  const all = [...weights];
  if (!all.some(([, w]) => w > 0)) {
    add(x.payer, x.total);
    return { parts, off: true };
  }
  splitProportionally(x.total, all.map(([, w]) => w)).forEach((c, i) => add(all[i]![0], c));
  return { parts, off };
}

/** Who pays for someone's part in the end. */
export const payersFor = (people: readonly Share[], who: Who): Who[] => people.find((p) => p.who === who)?.coveredBy ?? [who];

/** Everyone's part (`of`), by who pays for it in the end. */
export const whoPays = (people: readonly Share[], parts: ReadonlyMap<Who, number>): { who: Who; of: Who; cents: number }[] =>
  [...parts].flatMap(([of, cents]) => {
    const by = payersFor(people, of);
    return splitProportionally(cents, by.map(() => 1)).map((c, i) => ({ who: by[i]!, of, cents: c }));
  });

/** What that comes to for each of them. */
export function inTheEnd(people: readonly Share[], parts: ReadonlyMap<Who, number>): Map<Who, number> {
  const out = new Map<Who, number>();
  for (const x of whoPays(people, parts)) out.set(x.who, (out.get(x.who) ?? 0) + x.cents);
  return out;
}

/** How much of one line is for people outside the household, as a fraction. */
export function outsideFraction(x: SplitInput, outside: ReadonlySet<Who>, line?: SplitLine): number {
  if (outside.size === 0) return 0;
  if (line && x.mode === "item") return line.who.length ? line.who.filter((w) => outside.has(w)).length / line.who.length : 0;
  return x.total === 0 ? 0 : outsideCents(x, outside) / x.total;
}

/** The part of a receipt that's for people outside the household: not our spending. */
export function outsideCents(x: SplitInput, outside: ReadonlySet<Who>): number {
  if (outside.size === 0) return 0;
  let s = 0;
  for (const [who, cents] of shareOut(x).parts) if (outside.has(who)) s += cents;
  return s;
}
