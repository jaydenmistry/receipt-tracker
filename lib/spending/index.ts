import "server-only";
import { and, eq, gte, inArray, isNotNull, isNull, lte, type SQL, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { visibleTo } from "@/lib/receipts/access";
import { loadSplits, outsiders, payerOf } from "@/lib/split";
import { contactWho, type SplitMode, userWho } from "@/lib/split/shares";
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

/** Receipts that are for someone, or covered by them, whole or in part: a user's or a contact's id. */
export function forPerson(id: string): SQL {
  return sql`(${r.splitMode} is null and ${r.ownerId} = ${id} or exists (select 1 from receipt_shares s where s.receipt_id = "receipts"."id" and (s.user_id = ${id} or s.contact_id::text = ${id} or s.covered_by && array[${userWho(id)}, ${contactWho(id)}])))`;
}

/** Receipts that count as spending: read (filed or awaiting a check), with a total and a date. Friends' shares are left out. */
export async function loadAllocations(scope: SpendScope, from: string, to: string, ownerId?: string | null): Promise<Allocation[]> {
  const where = [scopeSql(scope), inArray(r.status, ["filed", "needs_review"]), isNotNull(r.totalCents), gte(r.purchaseDate, from), lte(r.purchaseDate, to)];
  if (ownerId) where.push(forPerson(ownerId));
  const rows = await db
    .select({
      id: r.id,
      date: r.purchaseDate,
      ownerId: r.ownerId,
      categoryId: r.categoryId,
      totalCents: r.totalCents,
      merchantId: r.merchantId,
      merchantName: r.merchantName,
      paidById: r.paidById,
      splitMode: r.splitMode,
    })
    .from(r)
    .where(and(...where));
  if (rows.length === 0) return [];

  const items = new Map<string, { id: string; categoryId: string | null; totalCents: number; returned: boolean }[]>();
  const ids = rows.map((x) => x.id);
  const split = rows.filter((x) => x.splitMode !== null).map((x) => x.id);
  const [splits, outside] = split.length ? await Promise.all([loadSplits(split), outsiders()]) : [];
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = await db
      .select({ id: schema.lineItems.id, receiptId: schema.lineItems.receiptId, categoryId: schema.lineItems.categoryId, totalCents: schema.lineItems.totalCents, returned: schema.lineItems.returned })
      .from(schema.lineItems)
      .where(inArray(schema.lineItems.receiptId, ids.slice(i, i + 1000)));
    for (const it of chunk) items.set(it.receiptId, [...(items.get(it.receiptId) ?? []), it]);
  }

  const all = rows.flatMap((x) => {
    const s = splits?.get(x.id);
    return allocate({
      id: x.id,
      date: x.date!,
      ownerId: x.ownerId,
      categoryId: x.categoryId,
      totalCents: x.totalCents!,
      merchantId: x.merchantId,
      merchantName: x.merchantName,
      items: (items.get(x.id) ?? []).map((it) => ({ ...it, who: s?.lines.get(it.id) })),
      split: s && { payer: payerOf(x), mode: x.splitMode as SplitMode, people: s.people, outside: outside! },
    });
  });
  // One person's spending is only their part of what's split.
  return ownerId ? all.filter((a) => a.ownerId === ownerId) : all;
}

export async function loadCategoryTree() {
  const cats = await db.select().from(schema.categories);
  return { cats, byId: new Map(cats.map((c) => [c.id, c])), top: topLevelOf(cats) };
}
