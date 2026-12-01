import "server-only";
import { and, count, countDistinct, desc, eq, gt, inArray, isNotNull, max, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { merchantKey, tidyMerchantName } from "@/lib/merchants";
import { mergeProducts } from "@/lib/products/link";
import { formatSize } from "@/lib/products/match";
import { pricePoints, type PricePoint, type Purchase } from "@/lib/products/prices";
import { visibleTo } from "@/lib/receipts/access";
import { scopeSql, type SpendScope } from "@/lib/spending";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const r = schema.receipts;
const m = schema.merchants;
const li = schema.lineItems;
const p = schema.products;

/** Bought on this many receipts before an item gets a price history. */
export const OFTEN = 3;

/** The same receipts that count as spending everywhere else. */
const counted = [inArray(r.status, ["filed", "needs_review"]), isNotNull(r.totalCents), isNotNull(r.purchaseDate)];

const UUID = /^[0-9a-f-]{36}$/i;

export interface StoreRow {
  id: string;
  name: string;
  visits: number;
  yearCents: number;
  lastDate: string;
  categoryId: string | null;
}

export async function listStores(userId: string, year: string): Promise<StoreRow[]> {
  const yearCents = sql<number>`coalesce(sum(${r.totalCents}) filter (where ${r.purchaseDate} >= ${`${year}-01-01`}), 0)::int`;
  return db
    .select({
      id: m.id,
      name: m.name,
      visits: count(),
      yearCents,
      lastDate: sql<string>`max(${r.purchaseDate})::text`,
      categoryId: sql<string | null>`mode() within group (order by ${r.categoryId})`,
    })
    .from(r)
    .innerJoin(m, eq(m.id, r.merchantId))
    .where(and(visibleTo(userId), ...counted))
    .groupBy(m.id, m.name)
    .orderBy(desc(yearCents), desc(max(r.purchaseDate)), m.name);
}

/** A store as this person sees it, or null when none of its receipts are theirs to see. */
export async function getStore(userId: string, id: string) {
  if (!UUID.test(id)) return null;
  const store = await db.query.merchants.findFirst({ where: eq(m.id, id) });
  if (!store) return null;
  const rows = await db
    .select({ date: r.purchaseDate, cents: r.totalCents, categoryId: r.categoryId })
    .from(r)
    .where(and(visibleTo(userId), eq(r.merchantId, id), ...counted))
    .orderBy(r.purchaseDate);
  if (rows.length === 0) return null;
  const byMonth = new Map<string, number>();
  const cats = new Map<string, number>();
  for (const x of rows) {
    const month = x.date!.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + x.cents!);
    if (x.categoryId) cats.set(x.categoryId, (cats.get(x.categoryId) ?? 0) + 1);
  }
  const usual = [...cats].sort((a, b) => b[1] - a[1])[0]?.[0];
  const category = usual ? ((await db.query.categories.findFirst({ where: eq(schema.categories.id, usual) })) ?? null) : null;
  return { id: store.id, name: store.name, visits: rows.length, totalCents: rows.reduce((s, x) => s + x.cents!, 0), lastDate: rows.at(-1)!.date!, byMonth, category };
}

export interface ProductHistory {
  id: string;
  name: string;
  /** "1 gal", "per lb", or null when no receipt shows it. */
  size: string | null;
  points: PricePoint[];
}

/** Price points of the given products, as `scope` sees them. */
async function histories(scope: SpendScope, productIds: string[]): Promise<ProductHistory[]> {
  if (productIds.length === 0) return [];
  const rows = await db
    .select({ productId: p.id, name: p.name, size: p.size, unit: p.unit, receiptId: r.id, date: r.purchaseDate, merchantId: r.merchantId, merchantName: r.merchantName, quantity: li.quantity, paidCents: li.totalCents })
    .from(li)
    .innerJoin(r, eq(r.id, li.receiptId))
    .innerJoin(p, eq(p.id, li.productId))
    .where(and(inArray(p.id, productIds), scopeSql(scope), gt(li.totalCents, 0), ...counted));
  const by = new Map<string, { name: string; size: string | null; purchases: Purchase[] }>();
  for (const { productId, name, size, unit, ...x } of rows) {
    const had = by.get(productId) ?? { name, size: formatSize(size, unit), purchases: [] };
    had.purchases.push({ ...x, date: x.date! });
    by.set(productId, had);
  }
  return [...by].map(([id, x]) => ({ id, name: x.name, size: x.size, points: pricePoints(x.purchases) }));
}

/** Products on OFTEN or more receipts; at one store, those also bought there. */
export async function oftenBought(scope: SpendScope, merchantId?: string): Promise<ProductHistory[]> {
  const rows = await db
    .select({ id: li.productId })
    .from(li)
    .innerJoin(r, eq(r.id, li.receiptId))
    .where(and(isNotNull(li.productId), scopeSql(scope), gt(li.totalCents, 0), ...counted))
    .groupBy(li.productId)
    .having(and(sql`${countDistinct(r.id)} >= ${OFTEN}`, merchantId ? sql`bool_or(${r.merchantId} = ${merchantId})` : undefined));
  const list = await histories(
    scope,
    rows.map((x) => x.id!),
  );
  return list.sort((a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name));
}

export async function getProduct(userId: string, id: string): Promise<ProductHistory | null> {
  if (!UUID.test(id)) return null;
  return (await histories({ viewerId: userId }, [id]))[0] ?? null;
}

/** Of these products, the ones bought often enough for a history. */
export async function withHistory(userId: string, productIds: (string | null)[]): Promise<Set<string>> {
  const ids = [...new Set(productIds.filter((x): x is string => x !== null))];
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ id: li.productId })
    .from(li)
    .innerJoin(r, eq(r.id, li.receiptId))
    .where(and(inArray(li.productId, ids), visibleTo(userId), gt(li.totalCents, 0), ...counted))
    .groupBy(li.productId)
    .having(sql`${countDistinct(r.id)} >= ${OFTEN}`);
  return new Set(rows.map((x) => x.id!));
}

/** Every product this person has a purchase of, for "Same item as…". */
export async function productChoices(userId: string): Promise<{ id: string; name: string; size: string | null; times: number; stores: string[] }[]> {
  const rows = await db
    .select({ id: p.id, name: p.name, size: p.size, unit: p.unit, times: countDistinct(r.id), stores: sql<string[]>`array_remove(array_agg(distinct ${r.merchantName}), null)` })
    .from(li)
    .innerJoin(r, eq(r.id, li.receiptId))
    .innerJoin(p, eq(p.id, li.productId))
    .where(and(visibleTo(userId), gt(li.totalCents, 0), ...counted))
    .groupBy(p.id)
    .orderBy(p.name);
  return rows.map(({ unit, ...x }) => ({ ...x, size: formatSize(x.size, unit) }));
}

// ─── Names ───────────────────────────────────────────────────────────────────

/** The store a name means: its own key, an earlier name, or one merged into it. Added when new. */
export async function resolveStore(name: string): Promise<{ id: string; key: string; name: string }> {
  const key = merchantKey(name);
  const [alias] = await db.select({ id: m.id, key: m.key, name: m.name }).from(schema.merchantAliases).innerJoin(m, eq(m.id, schema.merchantAliases.merchantId)).where(eq(schema.merchantAliases.key, key));
  if (alias) return alias;
  await db.insert(m).values({ name, key }).onConflictDoNothing();
  const row = await db.query.merchants.findFirst({ where: eq(m.key, key) });
  return { id: row!.id, key: row!.key, name: row!.name };
}

/** The other store that already answers to this name, if any. */
export async function storeNamed(tx: Tx, name: string, except: string) {
  const key = merchantKey(name);
  const own = await tx.select({ id: m.id, name: m.name }).from(m).where(eq(m.key, key));
  const alias = await tx.select({ id: m.id, name: m.name }).from(schema.merchantAliases).innerJoin(m, eq(m.id, schema.merchantAliases.merchantId)).where(eq(schema.merchantAliases.key, key));
  return [...own, ...alias].find((x) => x.id !== except) ?? null;
}

/** Its receipts take the new name, and receipts read later under either name land here. */
export async function renameStore(tx: Tx, id: string, input: string): Promise<{ from: string; to: string } | null> {
  const store = await tx.query.merchants.findFirst({ where: eq(m.id, id) });
  if (!store) return null;
  const name = tidyMerchantName(input);
  const key = merchantKey(name);
  await tx.update(m).set({ name }).where(eq(m.id, id));
  if (key !== store.key) await tx.insert(schema.merchantAliases).values({ key, merchantId: id }).onConflictDoNothing();
  await tx.update(r).set({ merchantName: name }).where(eq(r.merchantId, id));
  await tx.update(schema.recurringSeries).set({ merchantName: name }).where(eq(schema.recurringSeries.merchantId, id));
  return { from: store.name, to: name };
}

/** Everything at `from` moves to `into`, and its name keeps leading there. */
export async function mergeStores(tx: Tx, from: string, into: string): Promise<boolean> {
  if (from === into) return false;
  const a = await tx.query.merchants.findFirst({ where: eq(m.id, from) });
  const b = await tx.query.merchants.findFirst({ where: eq(m.id, into) });
  if (!a || !b) return false;
  const w = schema.productWordings;
  const rules = schema.categoryRules;

  await tx.update(r).set({ merchantId: into, merchantName: b.name }).where(eq(r.merchantId, from));

  // The same wording at what turns out to be one store is one product.
  const theirs = new Map((await tx.select().from(w).where(eq(w.merchantId, into))).map((x) => [x.key, x.productId]));
  for (const mine of await tx.select().from(w).where(eq(w.merchantId, from))) {
    const other = theirs.get(mine.key);
    if (!other) await tx.update(w).set({ merchantId: into }).where(and(eq(w.merchantId, from), eq(w.key, mine.key)));
    else {
      const [now] = await tx.select({ id: w.productId }).from(w).where(and(eq(w.merchantId, from), eq(w.key, mine.key)));
      const [target] = await tx.select({ id: w.productId }).from(w).where(and(eq(w.merchantId, into), eq(w.key, mine.key)));
      if (now && target) await mergeProducts(tx, now.id, target.id);
    }
  }

  // A filing rule for the old name carries over unless the store has its own.
  const kept = await tx.select({ id: rules.id }).from(rules).where(and(eq(rules.matchType, "merchant"), eq(rules.pattern, b.key)));
  const old = and(eq(rules.matchType, "merchant"), eq(rules.pattern, a.key));
  if (kept.length) await tx.delete(rules).where(old);
  else await tx.update(rules).set({ pattern: b.key }).where(old);

  await tx.update(schema.merchantAliases).set({ merchantId: into }).where(eq(schema.merchantAliases.merchantId, from));
  await tx.update(schema.bankWordings).set({ merchantId: into }).where(eq(schema.bankWordings.merchantId, from));
  await tx.delete(m).where(eq(m.id, from)); // takes its leftover wordings and recurring series with it
  await tx.insert(schema.merchantAliases).values({ key: a.key, merchantId: into }).onConflictDoUpdate({ target: schema.merchantAliases.key, set: { merchantId: into } });
  return true;
}

/** How each store prints a product, for stores this person has receipts from. */
export async function productWordings(userId: string, productId: string): Promise<{ merchantId: string; store: string; key: string }[]> {
  const w = schema.productWordings;
  const seen = db.select({ id: r.merchantId }).from(r).where(and(visibleTo(userId), isNotNull(r.merchantId), ...counted));
  return db
    .select({ merchantId: w.merchantId, store: m.name, key: w.key })
    .from(w)
    .innerJoin(m, eq(m.id, w.merchantId))
    .where(and(eq(w.productId, productId), inArray(w.merchantId, seen)))
    .orderBy(m.name, w.key);
}
