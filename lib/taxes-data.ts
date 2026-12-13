import "server-only";
import { and, eq, gte, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { visibleTo } from "@/lib/receipts/access";
import { loadSplits, outsiders, splitInput } from "@/lib/split";
import { outsideFraction } from "@/lib/split/shares";

const r = schema.receipts;

export interface TaxEntry {
  receiptId: string;
  date: string;
  merchant: string | null;
  taxType: string;
  cents: number;
  /** Whole receipt, or one item off it. */
  what: string;
  ownerId: string | null;
  /** The item, when it's one. */
  lineId: string | null;
}

/**
 * Deductible spending for a year. A receipt marked deductible counts in full;
 * otherwise its individually-marked items count (the Advil on a grocery run).
 * What was for a friend doesn't count.
 */
export async function taxEntries(userId: string, year: number): Promise<TaxEntry[]> {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const base = and(visibleTo(userId), inArray(r.status, ["filed", "needs_review"]), gte(r.purchaseDate, from), lte(r.purchaseDate, to));

  const whole = await db
    .select({ id: r.id, date: r.purchaseDate, merchant: r.merchantName, taxType: r.taxType, cents: r.totalCents, ownerId: r.ownerId, category: schema.categories.name })
    .from(r)
    .leftJoin(schema.categories, eq(schema.categories.id, r.categoryId))
    .where(and(base, isNotNull(r.taxType), isNotNull(r.totalCents)));

  const items = await db
    .select({
      id: r.id,
      lineId: schema.lineItems.id,
      date: r.purchaseDate,
      merchant: r.merchantName,
      ownerId: r.ownerId,
      taxType: schema.lineItems.taxType,
      cents: schema.lineItems.totalCents,
      description: schema.lineItems.description,
      name: schema.lineItems.normalizedName,
    })
    .from(schema.lineItems)
    .innerJoin(r, eq(r.id, schema.lineItems.receiptId))
    .where(and(base, isNull(r.taxType), isNotNull(schema.lineItems.taxType)));

  const entries = [
    ...whole.map((w) => ({ receiptId: w.id, date: w.date!, merchant: w.merchant, taxType: w.taxType!, cents: w.cents!, what: w.category ?? "Whole receipt", ownerId: w.ownerId, lineId: null as string | null })),
    ...items.map((i) => ({ receiptId: i.id, date: i.date!, merchant: i.merchant, taxType: i.taxType!, cents: i.cents, what: i.name ?? i.description, ownerId: i.ownerId, lineId: i.lineId })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return withoutFriends(entries);
}

async function withoutFriends<E extends { receiptId: string; lineId: string | null; cents: number }>(entries: E[]): Promise<E[]> {
  const ids = [...new Set(entries.map((e) => e.receiptId))];
  if (ids.length === 0) return entries;
  const rows = await db.select({ id: r.id, totalCents: r.totalCents, ownerId: r.ownerId, paidById: r.paidById, splitMode: r.splitMode }).from(r).where(and(inArray(r.id, ids), isNotNull(r.splitMode), isNotNull(r.totalCents)));
  if (rows.length === 0) return entries;
  const li = schema.lineItems;
  const splitIds = rows.map((x) => x.id);
  const [outside, splits, items] = await Promise.all([outsiders(), loadSplits(splitIds), db.select({ id: li.id, receiptId: li.receiptId, totalCents: li.totalCents }).from(li).where(inArray(li.receiptId, splitIds))]);
  const inputs = new Map(rows.map((x) => [x.id, splitInput({ ...x, totalCents: x.totalCents! }, splits.get(x.id) ?? { people: [], lines: new Map() }, items.filter((it) => it.receiptId === x.id))]));
  return entries.flatMap((e) => {
    const input = inputs.get(e.receiptId);
    if (!input) return [e];
    const line = e.lineId ? { cents: e.cents, who: splits.get(e.receiptId)?.lines.get(e.lineId) ?? [] } : undefined;
    const cents = Math.round(e.cents * (1 - outsideFraction(input, outside, line)));
    return cents === 0 && e.cents !== 0 ? [] : [{ ...e, cents }];
  });
}

export async function taxYears(userId: string): Promise<number[]> {
  const rows = await db.selectDistinct({ y: r.purchaseDate }).from(r).where(and(visibleTo(userId), isNotNull(r.purchaseDate)));
  return [...new Set(rows.map((x) => Number(x.y!.slice(0, 4))))].sort((a, b) => b - a);
}
