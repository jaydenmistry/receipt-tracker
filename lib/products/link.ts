import "server-only";
import { and, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { nameKey, parseSize, stripSize, wordingKey, type Size, type Unit } from "./match";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface ItemToLink {
  description: string;
  /** Claude's plain product name, else its readable name, else null. */
  product?: string | null;
  normalizedName: string | null;
  size?: number | null;
  unit?: string | null;
  totalCents: number;
}

/** What a line says the product is, before looking anything up. Null when it names nothing in particular. */
function identify(it: ItemToLink): { name: string; size: Size | null } | null {
  if (it.totalCents <= 0) return null; // coupons, refunds
  const readable = it.product?.trim() || it.normalizedName?.trim() || null;
  if (!readable && !wordingKey(it.description)) return null;
  const size =
    it.size && it.unit ? { size: it.size, unit: it.unit as Unit } : (parseSize(it.normalizedName ?? "") ?? parseSize(it.product ?? "") ?? parseSize(it.description));
  return { name: stripSize(readable ?? it.description).slice(0, 120), size };
}

/**
 * The product of each line, creating the ones not seen before. The store's own
 * wording decides first; a readable name decides for wording new to the store.
 */
export async function linkItems(tx: Tx, merchantId: string | null, items: ItemToLink[]): Promise<(string | null)[]> {
  const { products, productNames, productWordings } = schema;
  const out: (string | null)[] = [];
  for (const it of items) {
    const id = identify(it);
    if (!id) {
      out.push(null);
      continue;
    }
    const wording = merchantId ? wordingKey(it.description) : null;
    const key = nameKey(id.name, id.size);

    const [byWording] = wording
      ? await tx.select({ id: products.id, size: products.size }).from(productWordings).innerJoin(products, eq(products.id, productWordings.productId)).where(and(eq(productWordings.merchantId, merchantId!), eq(productWordings.key, wording)))
      : [];
    if (byWording) {
      // The size turned up on a later receipt.
      if (byWording.size === null && id.size) {
        await tx.update(products).set(id.size).where(eq(products.id, byWording.id));
        if (key) await tx.insert(productNames).values({ key, productId: byWording.id }).onConflictDoNothing();
      }
      out.push(byWording.id);
      continue;
    }

    const [byName] = key ? await tx.select({ id: productNames.productId }).from(productNames).where(eq(productNames.key, key)) : [];
    let productId = byName?.id;
    if (!productId) {
      const [made] = await tx
        .insert(products)
        .values({ name: id.name, size: id.size?.size ?? null, unit: id.size?.unit ?? null })
        .returning({ id: products.id });
      productId = made!.id;
      if (key) await tx.insert(productNames).values({ key, productId }).onConflictDoNothing();
    }
    if (wording) await tx.insert(productWordings).values({ merchantId: merchantId!, key: wording, productId }).onConflictDoNothing();
    out.push(productId);
  }
  return out;
}

/** Worker job, at startup: give items saved before products existed their product. Does nothing once they all have one. */
export async function linkOldItems(): Promise<{ linked: number }> {
  const li = schema.lineItems;
  const r = schema.receipts;
  const rows = await db
    .select({ id: li.id, receiptId: li.receiptId, merchantId: r.merchantId, description: li.description, normalizedName: li.normalizedName, totalCents: li.totalCents })
    .from(li)
    .innerJoin(r, eq(r.id, li.receiptId))
    .where(and(isNull(li.productId), gt(li.totalCents, 0), isNotNull(r.merchantId)))
    .orderBy(r.purchaseDate, li.position);
  const byReceipt = new Map<string, typeof rows>();
  for (const row of rows) byReceipt.set(row.receiptId, [...(byReceipt.get(row.receiptId) ?? []), row]);
  let linked = 0;
  for (const list of byReceipt.values()) {
    await db.transaction(async (tx) => {
      const ids = await linkItems(tx, list[0]!.merchantId, list);
      for (const [i, productId] of ids.entries()) {
        if (!productId) continue;
        await tx.update(li).set({ productId }).where(eq(li.id, list[i]!.id));
        linked += 1;
      }
    });
  }
  return { linked };
}

/** Names of what the household buys often (shared receipts only), so Claude reuses them. */
export async function commonProducts(limit = 150): Promise<string[]> {
  const { products: p, lineItems: li, receipts: r } = schema;
  const rows = await db
    .select({ name: p.name })
    .from(li)
    .innerJoin(p, eq(p.id, li.productId))
    .innerJoin(r, eq(r.id, li.receiptId))
    .where(and(isNull(r.deletedAt), eq(r.visibility, "household")))
    .groupBy(p.name)
    .having(sql`count(distinct ${r.id}) >= 2`)
    .orderBy(sql`count(distinct ${r.id}) desc`, p.name)
    .limit(limit);
  return rows.map((x) => x.name.replace(/\s+/g, " "));
}

/** Everything known as `from` becomes `into`. */
export async function mergeProducts(tx: Tx, from: string, into: string): Promise<void> {
  if (from === into) return;
  const { products, productNames, productWordings, lineItems } = schema;
  const both = await tx.select().from(products).where(inArray(products.id, [from, into]));
  const a = both.find((x) => x.id === from);
  const b = both.find((x) => x.id === into);
  if (!a || !b) return;
  await tx.update(lineItems).set({ productId: into }).where(eq(lineItems.productId, from));
  await tx.update(productNames).set({ productId: into }).where(eq(productNames.productId, from));
  await tx.update(productWordings).set({ productId: into }).where(eq(productWordings.productId, from));
  if (b.size === null && a.size !== null) await tx.update(products).set({ size: a.size, unit: a.unit }).where(eq(products.id, into));
  await tx.delete(products).where(eq(products.id, from));
}

/** Takes one store's wording back out of a product, into a product of its own. */
export async function separateWording(tx: Tx, productId: string, merchantId: string, key: string): Promise<string | null> {
  const { products, productWordings: w, lineItems: li, receipts: r } = schema;
  const [row] = await tx.select().from(w).where(and(eq(w.productId, productId), eq(w.merchantId, merchantId), eq(w.key, key)));
  if (!row) return null;
  const lines = (
    await tx
      .select({ id: li.id, description: li.description, normalizedName: li.normalizedName })
      .from(li)
      .innerJoin(r, eq(r.id, li.receiptId))
      .where(and(eq(li.productId, productId), eq(r.merchantId, merchantId)))
  ).filter((l) => wordingKey(l.description) === key);
  const readable = lines.find((l) => l.normalizedName)?.normalizedName ?? lines[0]?.description ?? key;
  const size = parseSize(readable);
  const [made] = await tx.insert(products).values({ name: stripSize(readable).slice(0, 120), size: size?.size ?? null, unit: size?.unit ?? null }).returning({ id: products.id });
  await tx.update(w).set({ productId: made!.id }).where(and(eq(w.merchantId, merchantId), eq(w.key, key)));
  if (lines.length) await tx.update(li).set({ productId: made!.id }).where(inArray(li.id, lines.map((l) => l.id)));
  return made!.id;
}
