"use server";

import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { accountSeenBy, feedDays, getAccount, getCharge, linkCharge, receiptChoices, rematch, whileNotMatching } from "@/lib/bank";
import { fingerprints, MAX_ROWS } from "@/lib/bank/csv";
import { bankKey, CHARGE_KINDS, cleanDescription } from "@/lib/bank/describe";
import { MAX_TIP } from "@/lib/bank/match";
import { db, schema } from "@/lib/db";
import type { Receipt } from "@/lib/db/schema";
import { enqueue } from "@/lib/jobs";
import { merchantKey, tidyMerchantName } from "@/lib/merchants";
import { canEdit, findReceipt } from "@/lib/receipts/access";
import { cardsChanged } from "@/lib/receipts/changed";
import { buildSearchText } from "@/lib/receipts/extract";
import { syncNow } from "@/lib/plaid/sync";
import { assertUser, AuthError } from "@/lib/session";
import { canCover, canPick, coverOf, loadPeople, saveSplit, startOf } from "@/lib/split";
import { partsOf, someoneOwes } from "@/lib/split/choices";
import { MOST_PEOPLE, userWho, type Who } from "@/lib/split/shares";
import { resolveStore } from "@/lib/stores";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const a = schema.bankAccounts;
const c = schema.bankCharges;
const m = schema.chargeMatches;

const uuid = z.string().uuid();
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const last4 = z.string().regex(/^\d{4}$/);

function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  if (err instanceof z.ZodError) return { ok: false, error: "Something in there isn't right. Check it and try again." };
  console.error(err);
  return { ok: false, error: "Couldn't save. Try again." };
}

async function chargeFor(id: string) {
  const user = await assertUser("member");
  const charge = await getCharge(user.id, uuid.parse(id));
  if (!charge) throw new AuthError(403, "You can't change this charge.");
  return { user, charge };
}

/** Pulled down on Bank charges: what the banks have now, not at the next round in a few hours. */
export async function fetchCharges(): Promise<void> {
  await assertUser("member");
  await syncNow();
}

// ─── Uploading ───────────────────────────────────────────────────────────────

const Rows = z
  .array(z.object({ date: iso, description: z.string().min(1).max(300), cents: z.number().int().min(-1_000_000_000).max(1_000_000_000), kind: z.enum(CHARGE_KINDS), last4: last4.nullable() }))
  .min(1)
  .max(MAX_ROWS);

const col = z.number().int().min(0).max(200);
const Columns = z.object({ date: col, description: col, amount: col.nullable(), debit: col.nullable(), credit: col.nullable(), type: col.nullable(), card: col.nullable(), status: col.nullable(), bought: z.boolean() });

const Upload = z.object({
  account: z.union([uuid, z.object({ kind: z.enum(["card", "checking"]), name: z.string().trim().min(1).max(60), last4: last4.nullable(), holderId: z.string().max(100).nullable() })]),
  rows: Rows,
  format: z.object({ layout: z.string().min(1).max(500), columns: Columns, negative: z.boolean() }),
});
export type UploadInput = z.infer<typeof Upload>;

const tidy = (rows: z.infer<typeof Rows>) => rows.map((x) => ({ ...x, description: cleanDescription(x.description) }));

/** Leaves out days a bank connection covers: the two word a charge differently, so it would be here twice. */
async function notCovered(accountId: string, rows: ReturnType<typeof tidy>) {
  const days = await feedDays(accountId);
  const left = days ? rows.filter((x) => x.date < days.from || x.date > days.to) : rows;
  return { rows: left, covered: rows.length - left.length };
}

/** How many of these charges an account already has. */
export async function countKnown(accountId: string, input: UploadInput["rows"]): Promise<Result<{ known: number }>> {
  try {
    const user = await assertUser("member");
    const account = await getAccount(user.id, uuid.parse(accountId));
    if (!account) throw new AuthError(403, "You can't add to this account.");
    const { rows, covered } = await notCovered(account.id, tidy(Rows.parse(input)));
    const marks = fingerprints(rows);
    return { ok: true, known: covered + (marks.length ? await db.$count(c, and(eq(c.accountId, account.id), inArray(c.fingerprint, marks))) : 0) };
  } catch (err) {
    return fail(err);
  }
}

/** Saves the charges in a file (never the file), then looks for their receipts. */
export async function addCharges(input: UploadInput): Promise<Result<{ importId: string | null; added: number; skipped: number; matched: number; check: number }>> {
  try {
    const user = await assertUser("member");
    const { account, rows: raw, format } = Upload.parse(input);
    if (typeof account !== "string" && account.holderId) {
      const holder = await db.query.user.findFirst({ where: and(eq(schema.user.id, account.holderId), eq(schema.user.disabled, false)) });
      if (!holder) return { ok: false, error: "Unknown person." };
    }
    if (typeof account === "string" && !(await getAccount(user.id, account))) throw new AuthError(403, "You can't add to this account.");
    const { rows, covered } = typeof account === "string" ? await notCovered(account, tidy(raw)) : { rows: tidy(raw), covered: 0 };
    if (rows.length === 0) return { ok: true, importId: null, added: 0, skipped: covered, matched: 0, check: 0 };
    const marks = fingerprints(rows);

    const saved = await db.transaction(async (tx) => {
      let accountId: string;
      if (typeof account === "string") accountId = account;
      else {
        const [made] = await tx
          .insert(a)
          .values({ kind: account.kind, name: account.name, last4s: account.last4 ? [account.last4] : [], holderId: account.holderId, visibility: account.kind === "checking" ? "private" : "household", addedById: user.id })
          .returning({ id: a.id });
        accountId = made!.id;
      }
      const dates = rows.map((x) => x.date).sort();
      const [upload] = await tx.insert(schema.bankImports).values({ accountId, uploadedById: user.id, fromDate: dates[0]!, toDate: dates.at(-1)!, added: 0 }).returning({ id: schema.bankImports.id });
      const always = new Set((await tx.select({ key: schema.bankIgnores.key }).from(schema.bankIgnores).where(eq(schema.bankIgnores.accountId, accountId))).map((x) => x.key));
      const ids: string[] = [];
      for (let i = 0; i < rows.length; i += 500) {
        const values = rows.slice(i, i + 500).map((x, n) => {
          const key = bankKey(x.description);
          return { accountId, importId: upload!.id, date: x.date, bought: format.columns.bought, description: x.description, key, amountCents: x.cents, kind: x.kind, ignored: always.has(key), fingerprint: marks[i + n]! };
        });
        ids.push(...(await tx.insert(c).values(values).onConflictDoNothing().returning({ id: c.id })).map((x) => x.id));
      }
      // Kept even when nothing was new: it says which days this card is covered for.
      await tx.update(schema.bankImports).set({ added: ids.length }).where(eq(schema.bankImports.id, upload!.id));
      await tx
        .insert(schema.csvFormats)
        .values(format)
        .onConflictDoUpdate({ target: schema.csvFormats.layout, set: { columns: format.columns, negative: format.negative, updatedAt: new Date() } });
      return { importId: upload!.id, ids };
    });
    await cardsChanged();
    const states = await db.select({ state: m.state, n: sql<number>`count(*)::int` }).from(m).innerJoin(c, eq(c.id, m.chargeId)).where(eq(c.importId, saved.importId)).groupBy(m.state);
    const n = (s: string) => states.find((x) => x.state === s)?.n ?? 0;
    refresh();
    return { ok: true, importId: saved.ids.length ? saved.importId : null, added: saved.ids.length, skipped: covered + rows.length - saved.ids.length, matched: n("auto"), check: n("suggested") };
  } catch (err) {
    return fail(err);
  }
}

/** Takes an upload's charges out again. */
export async function removeUpload(importId: string): Promise<Result> {
  try {
    const user = await assertUser("member");
    const i = schema.bankImports;
    const [upload] = await db.select({ id: i.id }).from(i).innerJoin(a, eq(a.id, i.accountId)).where(and(eq(i.id, uuid.parse(importId)), eq(i.source, "file"), accountSeenBy(user.id)));
    if (!upload) throw new AuthError(403, "You can't remove this upload.");
    await whileNotMatching((tx) => tx.delete(i).where(eq(i.id, upload.id)));
    await rematch();
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ─── Matching by hand ────────────────────────────────────────────────────────

async function receiptFor(id: string, user: { id: string; role: string }) {
  const receipt = await findReceipt(uuid.parse(id));
  if (!receipt || !canEdit(receipt, user)) throw new AuthError(403, "You can't match this receipt.");
  return receipt;
}

async function setTip(receiptId: string, by: number, userId: string) {
  const r = schema.receipts;
  await db
    .update(r)
    .set({ tipCents: sql`nullif(coalesce(${r.tipCents}, 0) + ${by}, 0)`, totalCents: sql`${r.totalCents} + ${by}`, updatedAt: new Date() })
    .where(eq(r.id, receiptId));
  await db.insert(schema.receiptEvents).values({ receiptId, userId, type: "edited", data: { changed: ["tip", "total"] } });
}

/** A charge a little over a receipt with no tip on it: the difference is the tip. */
async function linkWithTip(charge: { id: string; cents: number }, receipt: Receipt, userId: string) {
  const extra = charge.cents - (receipt.totalCents ?? charge.cents);
  const tip = extra > 0 && !receipt.tipCents && extra <= receipt.totalCents! * MAX_TIP ? extra : null;
  await linkCharge(charge.id, receipt.id, userId, { tipCents: tip });
  if (tip) await setTip(receipt.id, tip, userId);
}

/** "Yes, same purchase." A tip the receipt didn't show is added to it. */
export async function confirmMatch(id: string): Promise<Result> {
  try {
    const { user, charge } = await chargeFor(id);
    if (charge.state !== "suggested" || !charge.receipt) return { ok: false, error: "That suggestion is gone." };
    const receipt = await receiptFor(charge.receipt.id, user);
    if (charge.part) {
      // The parts were suggested together: one yes covers them all.
      const parts = await db.select({ id: m.chargeId }).from(m).innerJoin(c, eq(c.id, m.chargeId)).where(and(eq(m.receiptId, receipt.id), eq(m.state, "suggested"), eq(c.accountId, charge.accountId)));
      for (const p of parts) await linkCharge(p.id, receipt.id, user.id, { part: true });
    } else {
      await linkWithTip(charge, receipt, user.id);
    }
    await rematch();
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/**
 * "Not the same purchase": ends a match, or turns a suggestion down for good.
 * With `undo`, it's as if nobody had answered, so it can be suggested again.
 */
export async function refuseMatch(id: string, receiptId: string, undo = false): Promise<Result> {
  try {
    const { user, charge } = await chargeFor(id);
    const receipt = await receiptFor(receiptId, user);
    const [was] = await db.select().from(m).where(and(eq(m.chargeId, charge.id), eq(m.receiptId, receipt.id)));
    if (!was || was.state === "refused") return { ok: false, error: "They aren't matched any more." };
    const together = was.part && was.state === "suggested" ? eq(m.receiptId, receipt.id) : and(eq(m.chargeId, charge.id), eq(m.receiptId, receipt.id));
    const rows = and(together, eq(m.state, was.state));
    if (undo) await db.delete(m).where(rows);
    else await db.update(m).set({ state: "refused", tipCents: null, byId: user.id }).where(rows);
    if (was.tipCents) await setTip(receipt.id, -was.tipCents, user.id);
    await rematch();
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Receipts to pick from for "It's one I already have". */
export async function choicesFor(id: string): Promise<{ id: string; store: string | null; date: string | null; cents: number | null }[]> {
  const { user, charge } = await chargeFor(id);
  return receiptChoices(user.id, charge);
}

export async function pickReceipt(id: string, receiptId: string): Promise<Result> {
  try {
    const { user, charge } = await chargeFor(id);
    const receipt = await receiptFor(receiptId, user);
    // Less than the receipt's total: the rest was (or will be) charged separately.
    if (receipt.totalCents !== null && charge.cents > 0 && charge.cents < receipt.totalCents) await linkCharge(charge.id, receipt.id, user.id, { part: true });
    else await linkWithTip(charge, receipt, user.id);
    await rematch();
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ─── Charges with no receipt ─────────────────────────────────────────────────

/** Sets a charge aside. With `always`, everything worded like it on that account too, now and later. */
export async function ignoreCharge(id: string, always: boolean): Promise<Result<{ ids: string[] }>> {
  try {
    const { charge } = await chargeFor(id);
    const key = bankKey(charge.description);
    if (always) await db.insert(schema.bankIgnores).values({ accountId: charge.accountId, key }).onConflictDoNothing();
    const open = sql`not exists (select 1 from charge_matches cm where cm.charge_id = ${c.id} and cm.state in ('auto', 'confirmed'))`;
    const done = await db
      .update(c)
      .set({ ignored: true })
      .where(always ? and(eq(c.accountId, charge.accountId), eq(c.key, key), eq(c.ignored, false), open) : eq(c.id, charge.id))
      .returning({ id: c.id });
    await rematch();
    refresh();
    return { ok: true, ids: done.map((x) => x.id) };
  } catch (err) {
    return fail(err);
  }
}

/** Undo, and "This needs a receipt" on anything set aside. */
export async function restoreCharges(ids: string[]): Promise<Result> {
  try {
    const user = await assertUser("member");
    const list = z.array(uuid).min(1).max(MAX_ROWS).parse(ids);
    const rows = await db.select({ id: c.id, accountId: c.accountId, key: c.key, kind: c.kind, cents: c.amountCents }).from(c).innerJoin(a, eq(a.id, c.accountId)).where(and(inArray(c.id, list), accountSeenBy(user.id)));
    if (rows.length === 0) throw new AuthError(403, "You can't change these charges.");
    await db.transaction(async (tx) => {
      for (const x of rows) {
        const kind = x.kind === "purchase" || x.kind === "refund" ? x.kind : x.cents > 0 ? "purchase" : "refund";
        await tx.update(c).set({ ignored: false, kind }).where(eq(c.id, x.id));
        await tx.delete(schema.bankIgnores).where(and(eq(schema.bankIgnores.accountId, x.accountId), eq(schema.bankIgnores.key, x.key)));
      }
    });
    await rematch();
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export interface Draft {
  store: string;
  categoryId: string | null;
  /** Whose card or account it is. */
  paidBy: { id: string; name: string } | null;
  /** Who it's for until someone says: whoever's card it is, or whoever is asking, and the people they pay together with. */
  start: Who[];
  /** Who usually covers that. */
  cover: Who[] | null;
  /** The same when it's private: just them, and nobody covers it. */
  alone: Who;
  private: boolean;
}

/** What a receipt made from this charge starts out with. */
export async function draftFor(id: string): Promise<Draft> {
  const { user, charge } = await chargeFor(id);
  const r = schema.receipts;
  const key = merchantKey(charge.store);
  const [store] = await db.select({ id: schema.merchants.id, categoryId: schema.merchants.defaultCategoryId }).from(schema.merchants).where(eq(schema.merchants.key, key));
  const [rule] = await db.select({ categoryId: schema.categoryRules.categoryId }).from(schema.categoryRules).where(and(eq(schema.categoryRules.matchType, "merchant"), eq(schema.categoryRules.pattern, key)));
  const [usual] = store
    ? await db.select({ categoryId: r.categoryId }).from(r).where(and(eq(r.merchantId, store.id), eq(r.visibility, "household"), isNotNull(r.categoryId))).groupBy(r.categoryId).orderBy(desc(sql`count(*)`)).limit(1)
    : [];
  const account = await getAccount(user.id, charge.accountId);
  const owner = account?.holderId ?? user.id;
  const people = await loadPeople();
  const holder = account?.holderId ? people.get(userWho(account.holderId)) : null;
  return {
    store: charge.store,
    categoryId: rule?.categoryId ?? store?.categoryId ?? usual?.categoryId ?? null,
    paidBy: holder ? { id: owner, name: holder.name } : null,
    start: startOf(owner, people)?.forWho ?? [userWho(owner)],
    cover: coverOf(owner, people)?.who ?? null,
    alone: userWho(owner),
    private: account?.visibility === "private",
  };
}

const New = z.object({
  store: z.string().trim().min(1).max(200),
  date: iso,
  categoryId: uuid,
  forWho: z.array(z.string().max(110)).min(1).max(MOST_PEOPLE),
  /** Who covers the part of whoever's card it is, or of whoever is asking. */
  coveredBy: z.array(z.string().max(110)).max(10).default([]),
  /** Somebody picked that, rather than it being how it starts. */
  said: z.boolean(),
  private: z.boolean(),
});

/** A receipt without a photo, filled in from the charge. */
export async function createFromCharge(id: string, input: z.input<typeof New>): Promise<Result<{ receiptId: string }>> {
  try {
    const { user, charge } = await chargeFor(id);
    const v = New.parse(input);
    if (charge.state === "auto" || charge.state === "confirmed") return { ok: false, error: "This charge already has a receipt." };
    const [people, category, account] = await Promise.all([
      loadPeople(),
      db.query.categories.findFirst({ where: eq(schema.categories.id, v.categoryId) }),
      getAccount(user.id, charge.accountId),
    ]);
    const everyone = [...people.values()];
    const owner = account?.holderId ?? user.id;
    const parts = partsOf(v.forWho, everyone, userWho(owner), v.coveredBy);
    if (![...v.forWho, ...v.coveredBy].every((w) => people.get(w) && canPick(people.get(w)!, user.id)) || !canCover(people, parts)) return { ok: false, error: "Unknown person." };
    if (!category) return { ok: false, error: "Pick a category." };
    const typed = tidyMerchantName(v.store);
    const store = await resolveStore(typed);
    const now = new Date();
    // For someone else than whoever's card it is: they owe whoever pays its bill. Nobody's card, and split or covered: whoever writes it down paid.
    const paidById = account?.holderId ?? ((parts.length > 1 || parts[0]!.coveredBy) && someoneOwes(parts, everyone, userWho(user.id)) ? user.id : null);
    const made = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schema.receipts)
        .values({
          status: "filed",
          source: "manual",
          uploadedById: user.id,
          ownerId: owner,
          visibility: v.private ? "private" : "household",
          merchantId: store.id,
          merchantName: store.name,
          purchaseDate: v.date,
          totalCents: charge.cents,
          paymentMethod: "card",
          cardLast4: account?.kind === "card" ? (account.last4s[0] ?? null) : null,
          categoryId: category.id,
          taxType: category.taxType,
          extractionSource: "manual",
          reviewedById: user.id,
          reviewedAt: now,
          searchText: buildSearchText([store.name, category.name]),
        })
        .returning({ id: schema.receipts.id });
      await saveSplit(tx, row!.id, { paidById, mode: "even", people: parts, lines: [] }, { addedById: owner, assumed: !v.said });
      await tx.insert(schema.receiptEvents).values({ receiptId: row!.id, userId: user.id, type: "created", data: { source: "bank charge" } });
      return row!;
    });
    await linkCharge(charge.id, made.id, user.id);
    await rematch();
    const month = v.date.slice(0, 7);
    await enqueue("budget-check", { month }, { dedupeKey: `budget-check:${month}`, runAt: new Date(Date.now() + 60_000) });
    refresh();
    return { ok: true, receiptId: made.id };
  } catch (err) {
    return fail(err);
  }
}
