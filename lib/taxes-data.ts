import "server-only";
import { and, eq, gte, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { visibleTo } from "@/lib/receipts/access";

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
}

/**
 * Deductible spending for a year. A receipt marked deductible counts in full;
 * otherwise its individually-marked items count (the Advil on a grocery run).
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

  return [
    ...whole.map((w) => ({ receiptId: w.id, date: w.date!, merchant: w.merchant, taxType: w.taxType!, cents: w.cents!, what: w.category ?? "Whole receipt", ownerId: w.ownerId })),
    ...items.map((i) => ({ receiptId: i.id, date: i.date!, merchant: i.merchant, taxType: i.taxType!, cents: i.cents, what: i.name ?? i.description, ownerId: i.ownerId })),
  ].sort((a, b) => a.date.localeCompare(b.date));
}

export async function taxYears(userId: string): Promise<number[]> {
  const rows = await db.selectDistinct({ y: r.purchaseDate }).from(r).where(and(visibleTo(userId), isNotNull(r.purchaseDate)));
  return [...new Set(rows.map((x) => Number(x.y!.slice(0, 4))))].sort((a, b) => b - a);
}
