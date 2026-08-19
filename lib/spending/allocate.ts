/**
 * Where the money went. Pure functions, unit-tested.
 *
 * A receipt's TOTAL (what actually left the account, tax and savings
 * included) is split across its line-item categories in proportion to the
 * item amounts, so a Costco run counts as groceries + household + pharmacy
 * rather than one lump. Without categorized items, it all goes to the
 * receipt's category.
 */

export interface SpendReceipt {
  id: string;
  date: string; // YYYY-MM-DD
  ownerId: string | null;
  categoryId: string | null;
  totalCents: number;
  merchantId: string | null;
  merchantName: string | null;
  items: { categoryId: string | null; totalCents: number }[];
}

export interface Allocation {
  receiptId: string;
  date: string;
  ownerId: string | null;
  categoryId: string | null;
  cents: number;
  merchantId: string | null;
  merchantName: string | null;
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

export function allocate(r: SpendReceipt): Allocation[] {
  const base = { receiptId: r.id, date: r.date, ownerId: r.ownerId, merchantId: r.merchantId, merchantName: r.merchantName };
  const groups = new Map<string | null, number>();
  for (const it of r.items) {
    const cat = it.categoryId ?? r.categoryId;
    groups.set(cat, (groups.get(cat) ?? 0) + it.totalCents);
  }
  const entries = [...groups.entries()];
  // One bucket, no items, or discounts outweighing a bucket: keep it simple and honest.
  if (entries.length <= 1 || entries.some(([, v]) => v <= 0)) {
    return [{ ...base, categoryId: entries.length === 1 ? entries[0]![0] : r.categoryId, cents: r.totalCents }];
  }
  const parts = splitProportionally(
    r.totalCents,
    entries.map(([, v]) => v),
  );
  return entries.map(([categoryId], i) => ({ ...base, categoryId, cents: parts[i]! })).filter((a) => a.cents !== 0);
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
