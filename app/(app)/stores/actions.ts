"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { mergeProducts, separateWording } from "@/lib/products/link";
import { assertUser, AuthError } from "@/lib/session";
import { getProduct, getStore, mergeStores, renameStore, storeNamed } from "@/lib/stores";

export type ActionResult = { ok: true } | { ok: false; error: string };

const uuid = z.string().uuid();
const name = z.string().trim().min(1).max(100);

function fail(err: unknown): ActionResult {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  if (err instanceof z.ZodError) return { ok: false, error: "Check the name." };
  console.error(err);
  return { ok: false, error: "Couldn't save. Try again." };
}

/** Members can tidy the names of stores and items they can see. */
async function storeFor(id: string) {
  const user = await assertUser("member");
  const store = await getStore(user.id, uuid.parse(id));
  if (!store) throw new AuthError(403, "You can't change this store.");
  return store;
}

async function productFor(id: string) {
  const user = await assertUser("member");
  const product = await getProduct(user.id, uuid.parse(id));
  if (!product) throw new AuthError(403, "You can't change this item.");
  return product;
}

export async function saveStoreName(id: string, input: string): Promise<ActionResult> {
  try {
    const store = await storeFor(id);
    const to = name.parse(input);
    const clash = await db.transaction(async (tx) => {
      const other = await storeNamed(tx, to, store.id);
      if (!other) await renameStore(tx, store.id, to);
      return other;
    });
    if (clash) return { ok: false, error: `There's already a store called ${clash.name}. Use "Same store as another" to combine them.` };
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Combines this store into another, and goes there. */
export async function combineStores(id: string, intoId: string): Promise<ActionResult> {
  let into: string;
  try {
    const from = await storeFor(id);
    into = (await storeFor(intoId)).id;
    if (!(await db.transaction((tx) => mergeStores(tx, from.id, into)))) return { ok: false, error: "Pick a different store." };
  } catch (err) {
    return fail(err);
  }
  redirect(`/stores/${into}`);
}

export async function saveItemName(id: string, input: string): Promise<ActionResult> {
  try {
    const product = await productFor(id);
    await db.update(schema.products).set({ name: name.parse(input) }).where(eq(schema.products.id, product.id));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Combines this item into another, and goes there. Two known sizes that differ can't be one item. */
export async function combineItems(id: string, intoId: string): Promise<ActionResult> {
  let into: string;
  try {
    const from = await productFor(id);
    const target = await productFor(intoId);
    if (from.id === target.id) return { ok: false, error: "Pick a different item." };
    if (from.size && target.size && from.size !== target.size) return { ok: false, error: `Those are different sizes (${from.size} and ${target.size}).` };
    into = target.id;
    await db.transaction((tx) => mergeProducts(tx, from.id, into));
  } catch (err) {
    return fail(err);
  }
  redirect(`/items/${into}`);
}

/** Takes one store's wording back out as an item of its own. */
export async function separateItem(id: string, merchantId: string, key: string): Promise<ActionResult> {
  try {
    const product = await productFor(id);
    const store = await storeFor(merchantId);
    const w = schema.productWordings;
    const count = await db.$count(w, eq(w.productId, product.id));
    const mine = await db.$count(w, and(eq(w.productId, product.id), eq(w.merchantId, store.id), eq(w.key, z.string().max(300).parse(key))));
    if (count < 2 || mine === 0) return { ok: false, error: "There's nothing to separate." };
    await db.transaction((tx) => separateWording(tx, product.id, store.id, key));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
