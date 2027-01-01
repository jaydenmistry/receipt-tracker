import "server-only";
import { aliasedTable, and, asc, desc, eq, gte, inArray, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { groupBy } from "@/lib/group-by";
import { deletedFor, visibleTo } from "@/lib/receipts/access";
import { forPerson } from "@/lib/spending";
import { validDate } from "@/lib/receipts/derive";
import { wentBack } from "@/lib/returns";
import { blamesPhoto } from "@/lib/review";
import { type Found, whyFound, wordStarts } from "@/lib/search";
import { returnsAddedAs } from "@/lib/send-backs";

const r = schema.receipts;
const c = schema.categories;

export interface ReceiptFilters {
  q?: string;
  category?: string; // category id (includes its children), or "none"
  person?: string; // user or contact id
  status?: string;
  from?: string;
  to?: string;
  tax?: string;
  store?: string; // merchant id
}

export interface ReceiptRow {
  id: string;
  status: string;
  visibility: string;
  merchantName: string | null;
  purchaseDate: string | null;
  totalCents: number | null;
  reviewReasons: string[];
  createdAt: Date;
  categoryName: string | null;
  categoryIcon: string | null;
  categoryColor: string | null;
  ownerId: string | null;
  uploadedById: string | null;
  ownerName: string | null;
  ownerColor: string | null;
  /** Everyone it's for, when it's split or for someone without an account. */
  forPeople: { name: string; color: string }[] | null;
  thumbId: string | null;
  /** What came back of it, on returns this person can see. */
  returnedCents: number;
  /** In a search: what on it was found. */
  found?: Found | null;
}

const UUID = /^[0-9a-f-]{36}$/i;

function filterSql(userId: string, f: ReceiptFilters): SQL {
  const parts: SQL[] = [visibleTo(userId)];
  if (f.q?.trim()) {
    const q = f.q.trim().slice(0, 200);
    parts.push(
      or(
        sql`to_tsvector('english', ${r.searchText}) @@ websearch_to_tsquery('english', ${q})`,
        sql`${r.merchantName} ilike ${`%${q.replace(/[%_\\]/g, "\\$&")}%`}`,
        // Half-typed words too.
        and(...wordStarts(q).map((word) => sql`${r.searchText} || ' ' || coalesce(${r.merchantName}, '') ~* ${word}`)),
      )!,
    );
  }
  if (f.category === "none") parts.push(isNull(r.categoryId));
  else if (f.category && UUID.test(f.category)) {
    parts.push(or(eq(r.categoryId, f.category), inArray(r.categoryId, db.select({ id: c.id }).from(c).where(eq(c.parentId, f.category))))!);
  }
  if (f.person && f.person.length < 100) parts.push(forPerson(f.person));
  if (f.store && UUID.test(f.store)) parts.push(eq(r.merchantId, f.store));
  if (f.status && ["processing", "needs_review", "filed", "failed"].includes(f.status)) parts.push(eq(r.status, f.status));
  if (validDate(f.from)) parts.push(gte(r.purchaseDate, validDate(f.from)!));
  if (validDate(f.to)) parts.push(lte(r.purchaseDate, validDate(f.to)!));
  if (f.tax === "any") parts.push(sql`(${r.taxType} is not null or exists (select 1 from line_items li where li.receipt_id = ${r.id} and li.tax_type is not null))`);
  return and(...parts)!;
}

/** `by`: the day it was bought, or when it was added. */
export async function listReceipts(userId: string, f: ReceiptFilters, page = 1, pageSize = 50, by: "bought" | "added" = "bought") {
  const where = filterSql(userId, f);
  const owner = aliasedTable(schema.user, "owner");
  const rows: ReceiptRow[] = await db
    .select({
      id: r.id,
      status: r.status,
      visibility: r.visibility,
      merchantName: r.merchantName,
      purchaseDate: r.purchaseDate,
      totalCents: r.totalCents,
      reviewReasons: r.reviewReasons,
      createdAt: r.createdAt,
      categoryName: c.name,
      categoryIcon: c.icon,
      categoryColor: c.color,
      ownerId: r.ownerId,
      uploadedById: r.uploadedById,
      ownerName: owner.name,
      ownerColor: owner.color,
      forPeople: sql<ReceiptRow["forPeople"]>`(select json_agg(json_build_object('name', coalesce(u.name, x.name), 'color', coalesce(u.color, x.color)) order by s.position)
        from receipt_shares s left join "user" u on u.id = s.user_id left join contacts x on x.id = s.contact_id where s.receipt_id = ${r.id} and (x.id is null or x.household or x.added_by_id = ${userId}))`,
      thumbId: sql<string | null>`(select f.id from receipt_files f where f.receipt_id = ${r.id} and f.kind = 'page' order by f.page_no limit 1)`,
      returnedCents: sql<number>`coalesce((select sum(greatest(-x.total_cents, 0)) from receipts x where x.return_of_id = ${r.id} and x.deleted_at is null and (x.visibility = 'household' or ${userId} in (x.owner_id, x.uploaded_by_id, x.paid_by_id))), 0)::int`,
    })
    .from(r)
    .leftJoin(c, eq(c.id, r.categoryId))
    .leftJoin(owner, eq(owner.id, r.ownerId))
    .where(where)
    .orderBy(...(by === "added" ? [desc(r.createdAt)] : [sql`${r.purchaseDate} desc nulls first`, desc(r.createdAt)]))
    .limit(pageSize + 1)
    .offset((page - 1) * pageSize);

  const [totals] = await db
    .select({ count: sql<number>`count(*)::int`, sumCents: sql<number>`coalesce(sum(${r.totalCents}), 0)::bigint` })
    .from(r)
    .where(where);

  return {
    rows: await withFound(rows.slice(0, pageSize), f.q?.trim()),
    hasMore: rows.length > pageSize,
    count: totals?.count ?? 0,
    sumCents: Number(totals?.sumCents ?? 0),
  };
}

async function withFound(rows: ReceiptRow[], q: string | undefined): Promise<ReceiptRow[]> {
  if (!q || rows.length === 0) return rows;
  const li = schema.lineItems;
  const ids = rows.map((x) => x.id);
  const [items, notes] = await Promise.all([
    db.select({ receiptId: li.receiptId, description: li.description, normalizedName: li.normalizedName, totalCents: li.totalCents }).from(li).where(inArray(li.receiptId, ids)).orderBy(asc(li.position)),
    db.select({ id: r.id, notes: r.notes }).from(r).where(inArray(r.id, ids)),
  ]);
  const itemsOf = groupBy(items, (x) => x.receiptId);
  const noteOf = new Map(notes.map((x) => [x.id, x.notes]));
  return rows.map((x) => ({ ...x, found: whyFound(q, { store: x.merchantName, notes: noteOf.get(x.id) ?? null, items: itemsOf.get(x.id) ?? [] }) }));
}

export interface DeletedRow {
  id: string;
  merchantName: string | null;
  purchaseDate: string | null;
  totalCents: number | null;
  deletedAt: Date;
  /** Who deleted it. */
  by: string | null;
  byId: string | null;
  categoryIcon: string | null;
  categoryColor: string | null;
  thumbId: string | null;
}

/** Receipts that can still be brought back, the last one deleted first. */
export async function deletedReceipts(userId: string): Promise<DeletedRow[]> {
  const last = sql`(select e.user_id from receipt_events e where e.receipt_id = "receipts"."id" and e.type = 'deleted' order by e.id desc limit 1)`;
  const rows = await db
    .select({
      id: r.id,
      merchantName: r.merchantName,
      purchaseDate: r.purchaseDate,
      totalCents: r.totalCents,
      deletedAt: r.deletedAt,
      by: schema.user.name,
      byId: schema.user.id,
      categoryIcon: c.icon,
      categoryColor: c.color,
      thumbId: sql<string | null>`(select f.id from receipt_files f where f.receipt_id = "receipts"."id" and f.kind = 'page' order by f.page_no limit 1)`,
    })
    .from(r)
    .leftJoin(c, eq(c.id, r.categoryId))
    .leftJoin(schema.user, eq(schema.user.id, last))
    .where(deletedFor(userId))
    .orderBy(desc(r.deletedAt))
    .limit(200);
  return rows.map((x) => ({ ...x, deletedAt: x.deletedAt! }));
}

export const deletedCount = (userId: string): Promise<number> => db.$count(r, deletedFor(userId));

export async function householdPeople() {
  return db
    .select({ id: schema.user.id, name: schema.user.name, color: schema.user.color, role: schema.user.role })
    .from(schema.user)
    .where(eq(schema.user.disabled, false))
    .orderBy(asc(schema.user.createdAt));
}

export interface CategoryOption {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
  taxType: string | null;
  parentId: string | null;
  depth: 0 | 1;
}

/** Parents followed by their children, in sort order. */
export async function categoryOptions(): Promise<CategoryOption[]> {
  const rows = await db.select().from(c).where(eq(c.archived, false)).orderBy(asc(c.sortOrder), asc(c.name));
  const parents = rows.filter((x) => !x.parentId);
  const out: CategoryOption[] = [];
  for (const p of parents) {
    out.push({ id: p.id, name: p.name, slug: p.slug, icon: p.icon, color: p.color, taxType: p.taxType, parentId: null, depth: 0 });
    for (const ch of rows.filter((x) => x.parentId === p.id)) {
      out.push({ id: ch.id, name: ch.name, slug: ch.slug, icon: ch.icon, color: ch.color, taxType: ch.taxType, parentId: p.id, depth: 1 });
    }
  }
  return out;
}

/** Every category's icon and color, archived ones too: old receipts still wear them. */
export async function categoryLooks() {
  const rows = await db.select({ id: c.id, icon: c.icon, color: c.color }).from(c);
  return new Map(rows.map((x) => [x.id, x]));
}

export async function getReceiptDetail(userId: string, id: string) {
  if (!UUID.test(id)) return null;
  const receipt = await db.query.receipts.findFirst({ where: and(eq(r.id, id), visibleTo(userId)) });
  if (!receipt) return null;
  const [files, items, events, warranties] = await Promise.all([
    db.select().from(schema.receiptFiles).where(eq(schema.receiptFiles.receiptId, id)).orderBy(asc(schema.receiptFiles.pageNo)),
    db.select().from(schema.lineItems).where(eq(schema.lineItems.receiptId, id)).orderBy(asc(schema.lineItems.position)),
    db
      .select({ id: schema.receiptEvents.id, type: schema.receiptEvents.type, data: schema.receiptEvents.data, createdAt: schema.receiptEvents.createdAt, userName: schema.user.name })
      .from(schema.receiptEvents)
      .leftJoin(schema.user, eq(schema.user.id, schema.receiptEvents.userId))
      .where(eq(schema.receiptEvents.receiptId, id))
      .orderBy(desc(schema.receiptEvents.createdAt))
      .limit(30),
    db.select({ id: schema.warranties.id, itemName: schema.warranties.itemName, status: schema.warranties.status, returnBy: schema.warranties.returnBy, warrantyUntil: schema.warranties.warrantyUntil, returnClosedAt: schema.warranties.returnClosedAt, wentBack }).from(schema.warranties).where(eq(schema.warranties.receiptId, id)),
  ]);
  const duplicateOf = receipt.duplicateOfId
    ? await db.query.receipts.findFirst({ where: and(eq(r.id, receipt.duplicateOfId), visibleTo(userId)) })
    : null;
  return { receipt, files, items, events, warranties, duplicateOf: duplicateOf ?? null };
}

export interface ReceiptStatus {
  id: string;
  /** A receipt's own, or "return": it was about something going back to a store. */
  status: string;
  merchantName: string | null;
  totalCents: number | null;
  /** It didn't come out well, and it's one photo that can be taken again. */
  retake: boolean;
  thumbId: string | null;
  back?: { id: string; title: string; sendBy: string | null; droppedOn: string | null; asksWhich: boolean };
}

type AddedAs = Awaited<ReturnType<typeof returnsAddedAs>>;

/** The last one added first. What's a return by now isn't a receipt any more. */
function latest(receipts: { at: Date; status: ReceiptStatus }[], returns: AddedAs): ReceiptStatus[] {
  const gone = new Set(returns.map((x) => x.id));
  return [...receipts.filter((x) => !gone.has(x.status.id)), ...returns.map((x) => ({ at: x.at, status: asStatus(x) }))].sort((x, y) => y.at.getTime() - x.at.getTime()).map((x) => x.status);
}

const asStatus = (x: AddedAs[number]): ReceiptStatus => ({
  id: x.id,
  status: "return",
  merchantName: x.title,
  totalCents: null,
  retake: false,
  thumbId: x.thumbId,
  back: { id: x.returnId, title: x.title, sendBy: x.sendBy, droppedOn: x.droppedOn, asksWhich: x.asksWhich },
});

/** Where receipts just added stand. Ones that are gone, or aren't theirs to see, are left out. */
export async function receiptStatuses(userId: string, ids: string[]): Promise<ReceiptStatus[]> {
  if (ids.length === 0) return [];
  const receipts = await statusesWhere(and(inArray(r.id, ids), visibleTo(userId))!);
  // After that, not at the same time: one that becomes a return in between would be in neither, and drop off their list.
  return latest(receipts, await returnsAddedAs(userId, { receiptIds: ids }));
}

async function statusesWhere(where: SQL): Promise<{ at: Date; status: ReceiptStatus }[]> {
  const photos = sql<number>`(select count(*) from receipt_files f where f.receipt_id = "receipts"."id" and f.kind = 'page' and f.display_key is distinct from f.original_key)::int`;
  const thumbId = sql<string | null>`(select f.id from receipt_files f where f.receipt_id = "receipts"."id" and f.kind = 'page' order by f.page_no limit 1)`;
  const rows = await db.select({ id: r.id, status: r.status, merchantName: r.merchantName, totalCents: r.totalCents, reasons: r.reviewReasons, photos, thumbId, at: r.createdAt }).from(r).where(where).orderBy(desc(r.createdAt), desc(r.id)).limit(50);
  return rows.map(({ reasons, photos: n, at, ...x }) => ({ at, status: { ...x, retake: n === 1 && blamesPhoto(x.status, reasons) } }));
}

/** What this person added today, the last one first. Just after midnight, the last few hours too. Not ones typed in or made from a bank charge: there's no paper to put away. */
export async function addedToday(userId: string, tz: string): Promise<{ /** When this was: "today" doesn't stay true. */ at: number; list: ReceiptStatus[] }> {
  const since = sql`least(date_trunc('day', now() at time zone ${tz}) at time zone ${tz}, now() - interval '3 hours')`;
  const receipts = await statusesWhere(and(eq(r.uploadedById, userId), visibleTo(userId), ne(r.source, "manual"), gte(r.createdAt, since))!);
  return { at: Date.now(), list: latest(receipts, await returnsAddedAs(userId, { since })) };
}

export async function reviewCount(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(r)
    .where(and(visibleTo(userId), eq(r.status, "needs_review")));
  return row?.n ?? 0;
}
