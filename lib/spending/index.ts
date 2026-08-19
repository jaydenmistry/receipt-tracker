import "server-only";
import { and, eq, gte, inArray, isNotNull, isNull, lte, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { visibleTo } from "@/lib/receipts/access";
import { allocate, topLevelOf, type Allocation } from "./allocate";

export * from "./allocate";

const r = schema.receipts;

/**
 * viewer: what one person sees (household receipts + their own private ones).
 * household: shared numbers only (budget alerts, reports for everyone).
 */
export type SpendScope = { viewerId: string } | { household: true };

export function scopeSql(scope: SpendScope): SQL {
  return "viewerId" in scope ? visibleTo(scope.viewerId) : and(isNull(r.deletedAt), eq(r.visibility, "household"))!;
}

/** Receipts that count as spending: read (filed or awaiting a check), with a total and a date. */
export async function loadAllocations(scope: SpendScope, from: string, to: string, ownerId?: string | null): Promise<Allocation[]> {
  const where = [scopeSql(scope), inArray(r.status, ["filed", "needs_review"]), isNotNull(r.totalCents), gte(r.purchaseDate, from), lte(r.purchaseDate, to)];
  if (ownerId) where.push(eq(r.ownerId, ownerId));
  const rows = await db
    .select({
      id: r.id,
      date: r.purchaseDate,
      ownerId: r.ownerId,
      categoryId: r.categoryId,
      totalCents: r.totalCents,
      merchantId: r.merchantId,
      merchantName: r.merchantName,
    })
    .from(r)
    .where(and(...where));
  if (rows.length === 0) return [];

  const items = new Map<string, { categoryId: string | null; totalCents: number }[]>();
  const ids = rows.map((x) => x.id);
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = await db
      .select({ receiptId: schema.lineItems.receiptId, categoryId: schema.lineItems.categoryId, totalCents: schema.lineItems.totalCents })
      .from(schema.lineItems)
      .where(inArray(schema.lineItems.receiptId, ids.slice(i, i + 1000)));
    for (const it of chunk) items.set(it.receiptId, [...(items.get(it.receiptId) ?? []), it]);
  }

  return rows.flatMap((x) =>
    allocate({
      id: x.id,
      date: x.date!,
      ownerId: x.ownerId,
      categoryId: x.categoryId,
      totalCents: x.totalCents!,
      merchantId: x.merchantId,
      merchantName: x.merchantName,
      items: items.get(x.id) ?? [],
    }),
  );
}

export async function loadCategoryTree() {
  const cats = await db.select().from(schema.categories);
  return { cats, byId: new Map(cats.map((c) => [c.id, c])), top: topLevelOf(cats) };
}
