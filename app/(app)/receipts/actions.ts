"use server";

import { and, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { formatDate, money as showMoney, parseMoney } from "@/lib/format";
import { enqueue } from "@/lib/jobs";
import { merchantKey, tidyMerchantName } from "@/lib/merchants";
import { splitReceiptPhoto } from "@/lib/photo/splits";
import { type Answer, answered, questionsFor } from "@/lib/questions";
import { canEdit, findReceipt, KEPT_DAYS, visibleTo } from "@/lib/receipts/access";
import { receiptsChanged } from "@/lib/receipts/changed";
import { linkItems } from "@/lib/products/link";
import { validDate } from "@/lib/receipts/derive";
import { buildSearchText, todayIso } from "@/lib/receipts/extract";
import { listReceipts, type ReceiptRow, type ReceiptStatus, receiptStatuses } from "@/lib/receipts/queries";
import { ASKS, purchaseChoices, purchaseOffers, setPurchase } from "@/lib/returns";
import { assertUser, AuthError } from "@/lib/session";
import { canCover, canPick, followPrivacy, loadPeople, loadSplits, saveSplit, theirFriend } from "@/lib/split";
import { MOST_PEOPLE } from "@/lib/split/shares";
import { resolveStore } from "@/lib/stores";
import { TAX_TYPES } from "@/lib/taxes";

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const uuid = z.string().uuid();
const taxType = z.enum(Object.keys(TAX_TYPES) as [string, ...string[]]).nullable();
const money = z.string().max(20);

const ItemInput = z.object({
  /** The saved line this is; left out for one just added. */
  id: uuid.optional(),
  description: z.string().trim().min(1).max(300),
  normalizedName: z.string().trim().max(300).nullable(),
  quantity: z.number().positive().max(100_000),
  total: money,
  categoryId: uuid.nullable(),
  taxType,
});

const SaveInput = z.object({
  id: uuid,
  merchantName: z.string().trim().max(200),
  purchaseDate: z.string().regex(ISO).or(z.literal("")),
  subtotal: money,
  tax: money,
  tip: money,
  /** Left out by a page from before there was such a field. */
  fees: money.default(""),
  discount: money,
  total: money,
  paymentMethod: z.enum(["card", "cash", "gift_card", "mobile", "check", "other", ""]),
  cardLast4: z.string().regex(/^(\d{4})?$/),
  categoryId: uuid.nullable(),
  taxType,
  /** Who paid and who it's for, when changed here. */
  paidById: z.string().max(100).optional(),
  forWho: z
    .array(z.object({ who: z.string().max(110), cents: z.null(), coveredBy: z.array(z.string().max(110)).min(1).max(10).optional() }))
    .min(1)
    .max(MOST_PEOPLE)
    .optional(),
  visibility: z.enum(["household", "private"]),
  notes: z.string().max(2000),
  returnBy: z.string().regex(ISO).or(z.literal("")),
  items: z.array(ItemInput).max(300),
  markReviewed: z.boolean(),
  learnRule: z.boolean(),
});
export type SaveReceiptInput = z.infer<typeof SaveInput>;

async function editable(id: string) {
  const user = await assertUser("member");
  const receipt = await findReceipt(id);
  if (!receipt || !canEdit(receipt, user)) throw new AuthError(403, "You can't edit this receipt.");
  return { user, receipt };
}

function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  console.error(err);
  return { ok: false, error: "Couldn't save. Try again." };
}

export async function saveReceipt(raw: SaveReceiptInput): Promise<ActionResult> {
  try {
    const parsed = SaveInput.safeParse(raw);
    if (!parsed.success) return { ok: false, error: `Check the ${parsed.error.issues[0]?.path.join(".") || "form"} field.` };
    const input = parsed.data;
    const { user, receipt } = await editable(input.id);

    const cents: Record<string, number | null> = {};
    for (const k of ["subtotal", "tax", "tip", "fees", "discount", "total"] as const) {
      const v = input[k].trim();
      cents[k] = v === "" ? null : parseMoney(v);
      if (v !== "" && cents[k] === null) return { ok: false, error: `${k[0]!.toUpperCase()}${k.slice(1)} isn't a valid amount.` };
    }
    const items: (z.infer<typeof ItemInput> & { totalCents: number; position: number })[] = [];
    for (const [i, it] of input.items.entries()) {
      const t = parseMoney(it.total);
      if (t === null) return { ok: false, error: `Line ${i + 1} needs an amount.` };
      items.push({ ...it, totalCents: t, position: i });
    }
    if (input.markReviewed && (cents.total === null || !input.purchaseDate)) {
      return { ok: false, error: "Add the total and the date before filing." };
    }

    if (input.visibility === "private" && receipt.visibility !== "private" && receipt.ownerId !== user.id && receipt.uploadedById !== user.id) {
      return { ok: false, error: "Only the person this receipt belongs to can make it private." };
    }

    const payer = input.paidById && input.paidById !== (receipt.paidById ?? receipt.ownerId) ? input.paidById : null;
    const forWho = input.forWho ?? null;
    if (payer || forWho) {
      const everyone = await loadPeople();
      const on = (await loadSplits([receipt.id])).get(receipt.id)?.people ?? [];
      if (on.some((x) => theirFriend(everyone.get(x.who), user.id))) return { ok: false, error: "Only whoever split this receipt can change who it's for." };
      const named = [...(payer ? [`u:${payer}`] : []), ...(forWho ?? []).flatMap((x) => [x.who, ...(x.coveredBy ?? [])])];
      if (!named.every((w) => everyone.get(w) && canPick(everyone.get(w)!, user.id)) || !canCover(everyone, forWho ?? []) || new Set(forWho?.map((x) => x.who)).size !== (forWho?.length ?? 0)) return { ok: false, error: "Unknown person." };
    }

    const typed = input.merchantName ? tidyMerchantName(input.merchantName) : null;
    const merchant = typed ? await resolveStore(typed) : null;
    // A name the store used to have, or one merged into it, becomes the store's name; its own name can be retyped (capitals, say).
    const name = merchant && typed && merchantKey(typed) !== merchantKey(merchant.name) ? merchant.name : typed;
    const category = input.categoryId ? await db.query.categories.findFirst({ where: eq(schema.categories.id, input.categoryId) }) : null;
    if (input.categoryId && !category) return { ok: false, error: "Unknown category." };

    const changed: string[] = [];
    const compare: [string, unknown, unknown][] = [
      ["merchant", receipt.merchantName, name],
      ["date", receipt.purchaseDate, input.purchaseDate || null],
      ["total", receipt.totalCents, cents.total],
      ["category", receipt.categoryId, input.categoryId],
      ["who it's for", false, forWho !== null],
      ["who paid", false, payer !== null],
      ["visibility", receipt.visibility, input.visibility],
    ];
    for (const [field, a, b] of compare) if (a !== b) changed.push(field);

    const now = new Date();
    const filing = input.markReviewed && receipt.status !== "filed";
    await db.transaction(async (tx) => {
      // Lines are updated in place, so each keeps its product and any warranty tracked on it.
      const li = schema.lineItems;
      const saved = new Map((await tx.select().from(li).where(eq(li.receiptId, receipt.id))).map((x) => [x.id, x]));
      const kept = items.flatMap((it) => (it.id && saved.has(it.id) ? [it.id] : []));
      await tx.delete(li).where(and(eq(li.receiptId, receipt.id), kept.length ? notInArray(li.id, kept) : undefined));
      for (const it of items) {
        const was = it.id ? saved.get(it.id) : undefined;
        const same = was?.description === it.description;
        const normalizedName = same ? it.normalizedName || null : null;
        const values = {
          position: it.position,
          description: it.description,
          normalizedName,
          quantity: it.quantity,
          totalCents: it.totalCents,
          categoryId: it.categoryId ?? input.categoryId,
          taxType: it.taxType,
          unitPriceCents: was && was.quantity === it.quantity && was.totalCents === it.totalCents ? was.unitPriceCents : null,
          productId: same && was.productId ? was.productId : (await linkItems(tx, merchant?.id ?? null, [{ ...it, normalizedName }]))[0],
        };
        if (was) await tx.update(li).set(values).where(eq(li.id, was.id));
        else await tx.insert(li).values({ receiptId: receipt.id, ...values });
      }
      await tx
        .update(schema.receipts)
        .set({
          merchantName: name,
          merchantId: merchant?.id ?? null,
          purchaseDate: input.purchaseDate || null,
          subtotalCents: cents.subtotal,
          taxCents: cents.tax,
          tipCents: cents.tip,
          feesCents: cents.fees || null,
          discountCents: cents.discount,
          totalCents: cents.total,
          paymentMethod: input.paymentMethod || null,
          cardLast4: input.cardLast4 || null,
          categoryId: input.categoryId,
          taxType: input.taxType,
          visibility: input.visibility,
          notes: input.notes.trim() || null,
          returnBy: input.returnBy || null,
          // A person has now checked this: the worker will never overwrite it.
          reviewedById: user.id,
          reviewedAt: now,
          ...(input.markReviewed ? { status: "filed", reviewReasons: [], ...settled(receipt.reviewReasons) } : {}),
          searchText: buildSearchText([
            name,
            receipt.merchantAddress,
            category?.name,
            input.notes,
            input.cardLast4,
            ...items.flatMap((i) => [i.description, i.normalizedName]),
          ]),
          updatedAt: now,
        })
        .where(eq(schema.receipts.id, receipt.id));

      const paidById = payer ?? receipt.paidById ?? receipt.ownerId ?? user.id;
      if (forWho) await saveSplit(tx, receipt.id, { paidById, mode: "even", people: forWho, lines: [] });
      else if (payer) await tx.update(schema.receipts).set({ paidById, splitAt: now }).where(eq(schema.receipts.id, receipt.id));
      else if (input.visibility !== receipt.visibility) await followPrivacy(tx, receipt, input.visibility, user.id);

      if (input.learnRule && merchant && input.categoryId) {
        await tx
          .insert(schema.categoryRules)
          .values({ matchType: "merchant", pattern: merchant.key, categoryId: input.categoryId, taxType: input.taxType, createdById: user.id })
          .onConflictDoUpdate({
            target: [schema.categoryRules.matchType, schema.categoryRules.pattern],
            set: { categoryId: input.categoryId, taxType: input.taxType },
          });
      }
      await tx.insert(schema.receiptEvents).values({
        receiptId: receipt.id,
        userId: user.id,
        type: filing ? "reviewed" : "edited",
        data: { changed, rule: input.learnRule && merchant ? name : undefined },
      });
    });

    if ((filing || changed.includes("total") || changed.includes("date")) && input.purchaseDate) {
      const month = input.purchaseDate.slice(0, 7);
      await enqueue("budget-check", { month }, { dedupeKey: `budget-check:${month}`, runAt: new Date(Date.now() + 60_000) });
    }
    await receiptsChanged();
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Filed without saying which purchase a return is from: don't ask again. */
const settled = (reasons: string[]) => (reasons.includes(ASKS) ? { returnSettledAt: new Date() } : {});

/** Quick "looks right" from the review queue. */
export async function approveReceipt(id: string): Promise<ActionResult> {
  try {
    const { user, receipt } = await editable(id);
    if (receipt.totalCents === null || !receipt.purchaseDate) return { ok: false, error: "Open it and add the total and date first." };
    await db
      .update(schema.receipts)
      .set({ status: "filed", reviewReasons: [], reviewedById: user.id, reviewedAt: new Date(), updatedAt: new Date(), ...settled(receipt.reviewReasons) })
      .where(eq(schema.receipts.id, id));
    // What it was, so "Undo" can put it back exactly.
    await db.insert(schema.receiptEvents).values({ receiptId: id, userId: user.id, type: "reviewed", data: { quick: true, from: receipt.status, reasons: receipt.reviewReasons } });
    const month = receipt.purchaseDate.slice(0, 7);
    await enqueue("budget-check", { month }, { dedupeKey: `budget-check:${month}`, runAt: new Date(Date.now() + 60_000) });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

const AnswerInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("receipt") }),
  z.object({ kind: z.literal("duplicate") }),
  z.object({ kind: z.literal("total"), cents: z.number().int().min(-100_000_000).max(100_000_000) }),
  z.object({ kind: z.literal("date"), date: z.string() }),
  z.object({ kind: z.literal("several") }),
  z.object({ kind: z.literal("purchase"), receiptId: uuid.nullable() }),
  z.object({ kind: z.literal("category"), categoryId: uuid }),
]);

/** "Yes, several": on to outlining them. The receipt stays as it is until they're saved. */
export async function cutApart(id: string): Promise<{ ok: true; splitId: string } | { ok: false; error: string }> {
  try {
    const { user, receipt } = await editable(uuid.parse(id));
    const split = await splitReceiptPhoto(user.id, receipt);
    return split ? { ok: true, splitId: split.id } : { ok: false, error: "This receipt has no single photo to cut up." };
  } catch (err) {
    return fail(err) as { ok: false; error: string };
  }
}

/** One answer from Review. Files the receipt once nothing is left to ask. */
export async function answerQuestion(id: string, raw: Answer): Promise<{ ok: true; filed: boolean } | { ok: false; error: string }> {
  try {
    const { user, receipt } = await editable(uuid.parse(id));
    const a = AnswerInput.parse(raw);
    if (receipt.status !== "needs_review") return { ok: false, error: "Someone checked this one already." };
    if (a.kind === "date" && (!validDate(a.date) || a.date > todayIso())) return { ok: false, error: "Pick a day that isn’t in the future." };
    const category = a.kind === "category" ? await db.query.categories.findFirst({ where: eq(schema.categories.id, a.categoryId) }) : null;
    if (a.kind === "category" && !category) return { ok: false, error: "Pick a category." };
    const r = schema.receipts;
    const hasOther = receipt.duplicateOfId !== null && (await db.$count(r, and(eq(r.id, receipt.duplicateOfId), visibleTo(user.id)))) > 0;

    const hasPurchases = receipt.reviewReasons.includes(ASKS) && ((await purchaseOffers(user.id, [id])).get(id) ?? []).length > 0;

    const next = answered({ status: receipt.status, reasons: receipt.reviewReasons, totalCents: receipt.totalCents, purchaseDate: receipt.purchaseDate, categoryId: receipt.categoryId, hasOther, hasPurchases }, a);
    const filed = questionsFor(next).length === 0 && next.totalCents !== null && next.purchaseDate !== null;
    const now = new Date();
    const found = await db.transaction(async (tx) => {
      const li = schema.lineItems;
      const lines = category ? await tx.update(li).set({ categoryId: category.id }).where(and(eq(li.receiptId, id), isNull(li.categoryId))).returning({ id: li.id }) : [];
      await tx
        .update(r)
        .set({
          status: filed ? "filed" : "needs_review",
          reviewReasons: filed ? [] : [...next.reasons],
          totalCents: next.totalCents,
          purchaseDate: next.purchaseDate,
          categoryId: next.categoryId,
          ...(category ? { taxType: receipt.taxType ?? category.taxType, searchText: `${receipt.searchText} ${category.name.toLowerCase()}`.trim() } : {}),
          ...(a.kind === "duplicate" ? { duplicateOfId: null } : {}),
          // A person said so: reading it again on its own won't overwrite it.
          reviewedById: user.id,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(eq(r.id, id));
      // Exactly how it was, for Undo.
      const { status, reviewReasons, totalCents, purchaseDate, categoryId, taxType, duplicateOfId, reviewedById, visibility } = receipt;
      const was = { status, reviewReasons, totalCents, purchaseDate, categoryId, taxType, duplicateOfId, reviewedById, visibility, reviewedAt: receipt.reviewedAt?.toISOString() ?? null };
      // Before the event below, which has to be the latest one for Undo.
      if (a.kind === "purchase" && !(await setPurchase(tx, user.id, id, a.receiptId, { takeOver: true }))) return false;
      await tx.insert(schema.receiptEvents).values({ receiptId: id, userId: user.id, type: filed ? "reviewed" : "answered", data: { question: a.kind, was, lines: lines.map((l) => l.id) } });
      return true;
    });
    if (!found) return { ok: false, error: "That purchase isn’t here any more. Pick another one." };
    if (filed) {
      const month = next.purchaseDate!.slice(0, 7);
      await enqueue("budget-check", { month }, { dedupeKey: `budget-check:${month}`, runAt: new Date(Date.now() + 60_000) });
    }
    await receiptsChanged();
    // Now that its amount and date are known, a return can have a question of its own.
    const after = await db.query.receipts.findFirst({ where: eq(r.id, id), columns: { status: true } });
    refresh();
    return { ok: true, filed: after?.status === "filed" };
  } catch (err) {
    return fail(err) as { ok: false; error: string };
  }
}

const Was = z.object({
  question: z.string().optional(),
  was: z.object({
    status: z.string(),
    reviewReasons: z.array(z.string()),
    totalCents: z.number().nullable(),
    purchaseDate: z.string().nullable(),
    categoryId: z.string().nullable(),
    taxType: z.string().nullable(),
    duplicateOfId: z.string().nullable(),
    visibility: z.enum(["household", "private"]).optional(),
    reviewedById: z.string().nullable(),
    reviewedAt: z.coerce.date().nullable(),
  }),
  lines: z.array(z.string()),
});

/** Takes back the last answer, if nothing else has happened to the receipt since. */
export async function undoAnswer(id: string): Promise<ActionResult> {
  try {
    const { user } = await editable(uuid.parse(id));
    const e = schema.receiptEvents;
    const [last] = await db.select().from(e).where(eq(e.receiptId, id)).orderBy(desc(e.id)).limit(1);
    const data = Was.safeParse(last?.data);
    if (!last || !data.success || last.userId !== user.id || Date.now() - last.createdAt.getTime() > UNDO_WINDOW_MS) {
      return { ok: false, error: "It's too late to undo that. Open the receipt to change it." };
    }
    await db.transaction(async (tx) => {
      if (data.data.question === "purchase") {
        await setPurchase(tx, user.id, id, null, { takeOver: false });
        await tx.update(schema.receipts).set({ returnSettledAt: null }).where(eq(schema.receipts.id, id));
      }
      await tx.update(schema.receipts).set({ ...data.data.was, updatedAt: new Date() }).where(eq(schema.receipts.id, id));
      if (data.data.lines.length) await tx.update(schema.lineItems).set({ categoryId: null }).where(inArray(schema.lineItems.id, data.data.lines));
      await tx.insert(e).values({ receiptId: id, userId: user.id, type: "unanswered" });
    });
    await receiptsChanged();
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** From a return's own page: which purchase it's from, or, with null, that it isn't one of these. */
export async function setReturnOf(id: string, purchaseId: string | null): Promise<ActionResult> {
  try {
    const { user } = await editable(uuid.parse(id));
    const ok = await db.transaction((tx) => setPurchase(tx, user.id, id, uuid.nullable().parse(purchaseId), { takeOver: false }));
    if (!ok) return { ok: false, error: "That purchase isn’t here any more. Pick another one." };
    await receiptsChanged();
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export interface PurchaseChoice {
  id: string;
  name: string;
  detail: string;
  /** Searched too, but not shown. */
  also: string;
  photos: { id: string; pageNo: number; width: number | null; height: number | null }[];
}

/** Purchases a return could be from, for picking one by hand. */
export async function choosePurchase(id: string): Promise<PurchaseChoice[]> {
  const user = await assertUser("member");
  const rows = await purchaseChoices(user.id, uuid.parse(id));
  return rows.map((x) => ({ id: x.id, name: x.merchantName ?? "Unknown store", detail: `${formatDate(x.date)} · ${showMoney(x.totalCents)}`, also: x.items ?? "", photos: x.pages }));
}

export async function notDuplicate(id: string): Promise<ActionResult> {
  try {
    const { user } = await editable(id);
    await db
      .update(schema.receipts)
      .set({ duplicateOfId: null, reviewReasons: sql`array_remove(${schema.receipts.reviewReasons}, 'possible_duplicate')`, updatedAt: new Date() })
      .where(eq(schema.receipts.id, id));
    await db.insert(schema.receiptEvents).values({ receiptId: id, userId: user.id, type: "not_duplicate" });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function rereadReceipt(id: string): Promise<ActionResult> {
  try {
    const { user } = await editable(id);
    await db
      .update(schema.receipts)
      .set({ status: "processing", reviewReasons: [], lastError: null, reviewedAt: null, reviewedById: null, updatedAt: new Date() })
      .where(eq(schema.receipts.id, id));
    await db.insert(schema.receiptEvents).values({ receiptId: id, userId: user.id, type: "reread" });
    await enqueue("extract", { receiptId: id, force: true }, { dedupeKey: `extract:${id}`, maxAttempts: 4 });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Soft delete; Undo (the toast after deleting) calls restoreReceipt. From a
 * list the list refreshes in place; from the receipt's own page it goes back
 * to the list in the same round trip, so the page never renders deleted.
 */
export async function deleteReceipt(id: string, from: "list" | "page" = "list"): Promise<ActionResult> {
  try {
    const { user } = await editable(id);
    await db.update(schema.receipts).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(schema.receipts.id, id));
    await db.insert(schema.receiptEvents).values({ receiptId: id, userId: user.id, type: "deleted" });
    await receiptsChanged();
  } catch (err) {
    return fail(err);
  }
  if (from === "page") redirect("/receipts");
  refresh();
  return { ok: true };
}

const UNDO_WINDOW_MS = 10 * 60_000;

/** Brings back a deleted receipt: Undo, or later from Recently deleted. */
export async function restoreReceipt(id: string): Promise<ActionResult> {
  try {
    const user = await assertUser("member");
    const receipt = await findReceipt(uuid.parse(id));
    if (!receipt?.deletedAt || Date.now() - receipt.deletedAt.getTime() > KEPT_DAYS * 86_400_000 || !canEdit({ ...receipt, deletedAt: null }, user)) {
      throw new AuthError(403, "This receipt can't be brought back now.");
    }
    await db.update(schema.receipts).set({ deletedAt: null, updatedAt: new Date() }).where(eq(schema.receipts.id, id));
    await db.insert(schema.receiptEvents).values({ receiptId: id, userId: user.id, type: "restored" });
    await receiptsChanged();
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Private or shared with the household. Only the person it belongs to (or who
 * added it) can hide it. That can change who it's for (`moved`), and `undo`
 * takes that back with it, or leaves it alone if it didn't.
 */
export async function setReceiptVisibility(id: string, visibility: "household" | "private", undo?: { moved: boolean }): Promise<ActionResult<{ moved: boolean }>> {
  try {
    const next = z.enum(["household", "private"]).parse(visibility);
    const { user, receipt } = await editable(id);
    if (next === "private" && receipt.ownerId !== user.id && receipt.uploadedById !== user.id) {
      throw new AuthError(403, "Only the person this receipt belongs to can make it private.");
    }
    let moved = false;
    if (receipt.visibility !== next) {
      await db.transaction(async (tx) => {
        await tx.update(schema.receipts).set({ visibility: next, updatedAt: new Date() }).where(eq(schema.receipts.id, id));
        if (undo?.moved !== false) moved = await followPrivacy(tx, receipt, next, user.id, undo !== undefined);
      });
      await db.insert(schema.receiptEvents).values({ receiptId: id, userId: user.id, type: "edited", data: { changed: ["visibility"] } });
      await receiptsChanged();
    }
    refresh();
    return { ok: true, moved };
  } catch (err) {
    return fail(err);
  }
}

/** Undo a "Looks right": back to checking, with the reasons it had. */
export async function unapproveReceipt(id: string): Promise<ActionResult> {
  try {
    const { user, receipt } = await editable(id);
    if (receipt.status !== "filed" || receipt.reviewedById !== user.id || !receipt.reviewedAt || Date.now() - receipt.reviewedAt.getTime() > UNDO_WINDOW_MS) {
      return { ok: false, error: "It's too late to undo that. Open the receipt to change it." };
    }
    const e = schema.receiptEvents;
    const [last] = await db
      .select({ data: e.data })
      .from(e)
      .where(and(eq(e.receiptId, id), eq(e.type, "reviewed")))
      .orderBy(desc(e.createdAt))
      .limit(1);
    const was = (last?.data ?? {}) as { from?: unknown; reasons?: unknown };
    const reasons = Array.isArray(was.reasons) ? was.reasons.filter((r): r is string => typeof r === "string") : [];
    await db
      .update(schema.receipts)
      .set({ status: was.from === "failed" ? "failed" : "needs_review", reviewReasons: reasons, reviewedAt: null, reviewedById: null, updatedAt: new Date(), ...(reasons.includes(ASKS) ? { returnSettledAt: null } : {}) })
      .where(eq(schema.receipts.id, id));
    await db.insert(e).values({ receiptId: id, userId: user.id, type: "unreviewed" });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** For the list beside an open receipt: a search, or the latest ones. */
export async function findRows(q: string): Promise<{ rows: ReceiptRow[]; more: boolean }> {
  const user = await assertUser("viewer");
  const { rows, hasMore } = await listReceipts(user.id, { q: z.string().max(200).parse(q) });
  return { rows, more: hasMore };
}

/** How receipts that were just added are doing, while they're being read and when someone comes back to them. */
export async function checkOn(ids: string[]): Promise<ReceiptStatus[]> {
  const user = await assertUser("viewer");
  return receiptStatuses(user.id, z.array(uuid).max(50).parse(ids));
}
