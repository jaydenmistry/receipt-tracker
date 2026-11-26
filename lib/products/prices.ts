/** Price history arithmetic. Pure. */
import { unitPrice } from "./match";

/** Lines on one chart. Three colours are colour-blind-safe in any pairing, in both themes; a fourth would not be. */
export const MAX_SERIES = 3;

export interface Purchase {
  receiptId: string;
  date: string;
  merchantId: string | null;
  merchantName: string | null;
  quantity: number;
  paidCents: number;
}

export interface PricePoint extends Purchase {
  /** What one cost. */
  cents: number;
}

/** One point per receipt (the same thing rung up twice counts once), oldest first. */
export function pricePoints(purchases: Purchase[]): PricePoint[] {
  const by = new Map<string, Purchase>();
  for (const p of purchases) {
    const had = by.get(p.receiptId);
    by.set(p.receiptId, had ? { ...had, quantity: had.quantity + p.quantity, paidCents: had.paidCents + p.paidCents } : p);
  }
  return [...by.values()]
    .flatMap((p) => {
      const cents = unitPrice(p.paidCents, p.quantity);
      return cents === null ? [] : [{ ...p, cents }];
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.receiptId.localeCompare(b.receiptId));
}

/** The latest price at one store and how it moved since the visit before. */
export function latestAt(points: PricePoint[], merchantId: string): { point: PricePoint; changeCents: number | null } | null {
  const here = points.filter((p) => p.merchantId === merchantId);
  const last = here.at(-1);
  if (!last) return null;
  const before = here.at(-2);
  return { point: last, changeCents: before ? last.cents - before.cents : null };
}

/** The store whose latest price is lowest, among those visited since `since`. Needs two stores, and no tie. */
export function lowestLately(points: PricePoint[], since: string): PricePoint | null {
  const latest = new Map<string, PricePoint>();
  for (const p of points) if (p.merchantId && p.date >= since) latest.set(p.merchantId, p);
  const sorted = [...latest.values()].sort((a, b) => a.cents - b.cents);
  if (sorted.length < 2 || sorted[0]!.cents === sorted[1]!.cents) return null;
  return sorted[0]!;
}

export interface PriceJump {
  productId: string;
  name: string;
  merchant: string;
  fromCents: number;
  toCents: number;
}

/**
 * Items that got dearer in `month`: the latest price at a store against the
 * median of the last three there before that month. At least 10% and 25 cents.
 */
export function priceJumps(products: { id: string; name: string; points: PricePoint[] }[], month: string): PriceJump[] {
  const out: PriceJump[] = [];
  for (const p of products) {
    const stores = new Set(p.points.map((x) => x.merchantId));
    for (const store of stores) {
      if (!store) continue;
      const here = p.points.filter((x) => x.merchantId === store);
      const now = here.filter((x) => x.date.startsWith(month)).at(-1);
      const before = here.filter((x) => x.date < `${month}-01`).slice(-3);
      if (!now || before.length < 3) continue;
      const usual = before.map((x) => x.cents).sort((a, b) => a - b)[1]!;
      if (now.cents - usual >= 25 && now.cents >= usual * 1.1) out.push({ productId: p.id, name: p.name, merchant: now.merchantName ?? "Unknown store", fromCents: usual, toCents: now.cents });
    }
  }
  return out.sort((a, b) => b.toCents / b.fromCents - a.toCents / a.fromCents);
}
