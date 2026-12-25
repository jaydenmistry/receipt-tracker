import { lineWeight, payersFor, shareOut, type SplitInput, splitProportionally, type Who, whoId } from "@/lib/split/shares";

/**
 * Where the money went. Pure functions, unit-tested.
 *
 * A receipt's TOTAL (what actually left the account, tax and savings
 * included) is split across its line-item categories in proportion to the
 * item amounts, so a Costco run counts as groceries + household + pharmacy
 * rather than one lump. Without categorized items, it all goes to the
 * receipt's category.
 */

export { splitProportionally };

export interface SpendReceipt {
  id: string;
  date: string; // YYYY-MM-DD
  ownerId: string | null;
  categoryId: string | null;
  totalCents: number;
  merchantId: string | null;
  merchantName: string | null;
  items: { categoryId: string | null; totalCents: number; who?: Who[]; returned?: boolean }[];
  /** When it's for several people or someone without an account, or somebody else covers it. `outside`: friends, whose share isn't our spending. */
  split?: Pick<SplitInput, "payer" | "mode" | "people"> & { outside: ReadonlySet<Who> };
}

export interface Allocation {
  receiptId: string;
  date: string;
  /** Whose spending it is: a user, or a relative without an account. */
  ownerId: string | null;
  categoryId: string | null;
  cents: number;
  merchantId: string | null;
  merchantName: string | null;
}

export function allocate(r: SpendReceipt): Allocation[] {
  const whole = byCategory(r);
  if (!r.split) return whole;
  const { payer, mode, people, outside } = r.split;
  const lines = r.items.map((it) => ({ cents: it.totalCents, who: it.who ?? [], categoryId: it.categoryId ?? r.categoryId }));
  const base = { receiptId: r.id, date: r.date, merchantId: r.merchantId, merchantName: r.merchantName };
  return [...shareOut({ total: r.totalCents, payer, mode, people, lines }).parts].flatMap(([who, cents]) => {
    if (outside.has(who)) return [];
    // By item, someone's share is in the categories of their own items; otherwise in the receipt's.
    const weights = new Map<string | null, number>();
    const add = (id: string | null, w: number) => w > 0 && weights.set(id, (weights.get(id) ?? 0) + w);
    if (mode === "item") for (const l of lines) if (l.who.length ? l.who.includes(who) : who === payer) add(l.categoryId, lineWeight(l.cents, r.totalCents) / Math.max(1, l.who.length));
    if (weights.size === 0) for (const a of whole) add(a.categoryId, Math.abs(a.cents));
    const cats = [...weights];
    // What someone else covers is their spending, in the categories of what was bought.
    const by = payersFor(people, who);
    return splitProportionally(cents, cats.map(([, w]) => w)).flatMap((c, i) => splitProportionally(c, by.map(() => 1)).flatMap((x, j) => (x === 0 ? [] : [{ ...base, ownerId: whoId(by[j]!), categoryId: cats[i]![0], cents: x }])));
  });
}

function byCategory(r: SpendReceipt): Allocation[] {
  const base = { receiptId: r.id, date: r.date, ownerId: r.ownerId, merchantId: r.merchantId, merchantName: r.merchantName };
  const groups = new Map<string | null, number>();
  for (const it of r.items) {
    const cat = it.categoryId ?? r.categoryId;
    groups.set(cat, (groups.get(cat) ?? 0) + it.totalCents);
  }
  const entries = [...groups.entries()];
  const whole = (categoryId: string | null) => [{ ...base, categoryId, cents: r.totalCents }];
  if (entries.length <= 1) return whole(entries[0] ? entries[0][0] : r.categoryId);
  const each = (parts: number[]) => entries.map(([categoryId], i) => ({ ...base, categoryId, cents: parts[i]! })).filter((a) => a.cents !== 0);

  // All bought, or all given back.
  if (entries.every(([, v]) => (r.totalCents < 0 ? v < 0 : v > 0))) return each(splitProportionally(r.totalCents, entries.map(([, v]) => Math.abs(v))));

  // An exchange: what came back lowers its own category, and what was taken home raises its own. Tax goes with both.
  if (r.items.some((it) => it.returned)) {
    const sum = entries.reduce((s, [, v]) => s + v, 0);
    const rate = sum === r.totalCents ? 1 : r.totalCents / sum;
    if (rate >= 0.8 && rate <= 1.3) {
      const parts = entries.map(([, v]) => Math.round(v * rate));
      parts[0]! += r.totalCents - parts.reduce((s, v) => s + v, 0);
      return each(parts);
    }
  }
  // Discounts outweighing a bucket: keep it simple and honest.
  return whole(r.categoryId);
}

export interface CategoryNode {
  id: string;
  parentId: string | null;
}

/** Leaf category → its top-level category (budgets and charts work at the top level). */
export function topLevelOf(categories: CategoryNode[]): (id: string | null) => string | null {
  const parent = new Map(categories.map((c) => [c.id, c.parentId]));
  return (id) => (id ? (parent.get(id) ?? id) : null);
}

export function sumBy<K>(allocs: Allocation[], key: (a: Allocation) => K): Map<K, number> {
  const out = new Map<K, number>();
  for (const a of allocs) out.set(key(a), (out.get(key(a)) ?? 0) + a.cents);
  return out;
}

/** Spend that counts toward a budget on `categoryId` (the category itself and its children). */
export function spentInCategory(allocs: Allocation[], categoryId: string | null, top: (id: string | null) => string | null): number {
  let s = 0;
  for (const a of allocs) {
    if (categoryId === null || a.categoryId === categoryId || top(a.categoryId) === categoryId) s += a.cents;
  }
  return s;
}

export function monthsBetween(fromMonth: string, toMonth: string): string[] {
  const out: string[] = [];
  let [y, m] = fromMonth.split("-").map(Number) as [number, number];
  const [ty, tm] = toMonth.split("-").map(Number) as [number, number];
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function monthEnd(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
