/**
 * The numbers behind a monthly report. Pure: the caller loads allocations
 * (household-shared receipts only) and this works out what changed.
 */
import type { PriceJump } from "@/lib/products/prices";
import type { Allocation, CategoryNode } from "@/lib/spending/allocate";

export interface CategoryLine {
  id: string | null;
  name: string;
  icon: string;
  color: string;
  cents: number;
  prevCents: number;
  budgetCents: number | null;
}

export interface Unusual {
  receiptId: string;
  merchant: string;
  date: string;
  cents: number;
  typicalCents: number;
  /** What it was compared with: this store's usual receipt, or the category's. */
  basis: "merchant" | "category";
  categoryName: string | null;
}

export interface BillChange {
  merchant: string;
  kind: "changed" | "missed";
  fromCents: number;
  toCents: number | null;
  subscription: boolean;
}

export interface MonthStats {
  month: string;
  totalCents: number;
  prevTotalCents: number;
  receiptCount: number;
  prevReceiptCount: number;
  overallBudgetCents: number | null;
  categories: CategoryLine[];
  unusual: Unusual[];
  billChanges: BillChange[];
  /** Missing from reports written before price history existed. */
  priceJumps?: PriceJump[];
}

export interface SeriesInput {
  merchantId: string;
  merchantName: string;
  cadence: string;
  isSubscription: boolean;
}

export interface StatsInput {
  month: string;
  current: Allocation[];
  previous: Allocation[];
  /** The six months before `month` (includes `previous`). */
  history: Allocation[];
  categories: (CategoryNode & { name: string; icon: string; color: string })[];
  budgets: { categoryId: string | null; amountCents: number }[];
  series: SeriesInput[];
  priceJumps?: PriceJump[];
}

interface ReceiptTotal {
  receiptId: string;
  date: string;
  merchantId: string | null;
  merchantName: string | null;
  cents: number;
  /** Top-level category holding most of the money. */
  mainCategory: string | null;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
}

function receiptTotals(allocs: Allocation[], top: (id: string | null) => string | null): ReceiptTotal[] {
  const by = new Map<string, ReceiptTotal & { split: Map<string | null, number> }>();
  for (const a of allocs) {
    let r = by.get(a.receiptId);
    if (!r) {
      r = { receiptId: a.receiptId, date: a.date, merchantId: a.merchantId, merchantName: a.merchantName, cents: 0, mainCategory: null, split: new Map() };
      by.set(a.receiptId, r);
    }
    r.cents += a.cents;
    const t = top(a.categoryId);
    r.split.set(t, (r.split.get(t) ?? 0) + a.cents);
  }
  return [...by.values()].map(({ split, ...r }) => ({ ...r, mainCategory: [...split.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null }));
}

export function computeMonthStats(input: StatsInput): MonthStats {
  const byId = new Map(input.categories.map((c) => [c.id, c]));
  const top = (id: string | null): string | null => {
    let c = id ? byId.get(id) : undefined;
    while (c?.parentId) c = byId.get(c.parentId);
    return c?.id ?? null;
  };

  const cur = receiptTotals(input.current, top);
  const prev = receiptTotals(input.previous, top);
  const hist = receiptTotals(input.history, top);

  // Spending by top-level category, with last month and any budget beside it.
  const lines = new Map<string | null, CategoryLine>();
  const line = (id: string | null): CategoryLine => {
    let l = lines.get(id);
    if (!l) {
      const c = id ? byId.get(id) : undefined;
      l = { id, name: c?.name ?? "Uncategorized", icon: c?.icon ?? "circle-ellipsis", color: c?.color ?? "#94a3b8", cents: 0, prevCents: 0, budgetCents: null };
      lines.set(id, l);
    }
    return l;
  };
  for (const a of input.current) line(top(a.categoryId)).cents += a.cents;
  for (const a of input.previous) line(top(a.categoryId)).prevCents += a.cents;
  for (const b of input.budgets) if (b.categoryId) line(top(b.categoryId)).budgetCents = b.amountCents;
  const categories = [...lines.values()].filter((l) => l.cents > 0 || l.prevCents > 0).sort((a, b) => b.cents - a.cents || b.prevCents - a.prevCents);

  const recurring = new Map(input.series.map((s) => [s.merchantId, s]));

  // Unusual: well above this store's usual receipt, or (for a new store) the category's.
  const unusual: Unusual[] = [];
  for (const r of cur) {
    if (r.merchantId && recurring.has(r.merchantId)) continue;
    const sameStore = r.merchantId ? hist.filter((h) => h.merchantId === r.merchantId).map((h) => h.cents) : [];
    if (sameStore.length >= 3) {
      const typical = median(sameStore);
      if (r.cents >= typical * 2 && r.cents - typical >= 2500) unusual.push({ receiptId: r.receiptId, merchant: r.merchantName ?? "Unknown store", date: r.date, cents: r.cents, typicalCents: typical, basis: "merchant", categoryName: null });
      continue;
    }
    const sameCategory = hist.filter((h) => h.mainCategory === r.mainCategory).map((h) => h.cents);
    if (sameCategory.length >= 5) {
      const typical = median(sameCategory);
      if (r.cents >= typical * 3 && r.cents >= 7500)
        unusual.push({ receiptId: r.receiptId, merchant: r.merchantName ?? "Unknown store", date: r.date, cents: r.cents, typicalCents: typical, basis: "category", categoryName: r.mainCategory ? (byId.get(r.mainCategory)?.name ?? null) : null });
    }
  }
  unusual.sort((a, b) => b.cents - b.typicalCents - (a.cents - a.typicalCents));

  // Bills and subscriptions: a different amount from last time, or a monthly one that didn't come.
  const billChanges: BillChange[] = [];
  for (const s of input.series) {
    const now = cur.filter((r) => r.merchantId === s.merchantId).sort((a, b) => a.date.localeCompare(b.date));
    const before = hist.filter((r) => r.merchantId === s.merchantId).sort((a, b) => a.date.localeCompare(b.date));
    const last = before.at(-1);
    if (!last) continue;
    if (now.length > 0) {
      const latest = now.at(-1)!;
      if (Math.abs(latest.cents - last.cents) >= Math.max(100, last.cents * 0.05))
        billChanges.push({ merchant: s.merchantName, kind: "changed", fromCents: last.cents, toCents: latest.cents, subscription: s.isSubscription });
    } else if (s.cadence === "monthly" && prev.some((r) => r.merchantId === s.merchantId)) {
      billChanges.push({ merchant: s.merchantName, kind: "missed", fromCents: last.cents, toCents: null, subscription: s.isSubscription });
    }
  }
  billChanges.sort((a, b) => (a.kind === b.kind ? Math.abs((b.toCents ?? 0) - b.fromCents) - Math.abs((a.toCents ?? 0) - a.fromCents) : a.kind === "changed" ? -1 : 1));

  return {
    month: input.month,
    totalCents: cur.reduce((s, r) => s + r.cents, 0),
    prevTotalCents: prev.reduce((s, r) => s + r.cents, 0),
    receiptCount: cur.length,
    prevReceiptCount: prev.length,
    overallBudgetCents: input.budgets.find((b) => b.categoryId === null)?.amountCents ?? null,
    categories,
    unusual: unusual.slice(0, 5),
    billChanges: billChanges.slice(0, 8),
    priceJumps: (input.priceJumps ?? []).slice(0, 5),
  };
}
