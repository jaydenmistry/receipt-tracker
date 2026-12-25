"use server";

import { and, eq, gte, inArray, isNull, lte, not, or, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { keptOf, movedTo } from "@/lib/bank/statements";
import { db, schema } from "@/lib/db";
import { validDate } from "@/lib/receipts/derive";
import { assertUser, AuthError } from "@/lib/session";
import { theirCard } from "@/lib/statements";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
/** What someone had said about a charge, for Undo. */
export type Was = { id: string; kept: number | null }[];

const a = schema.bankAccounts;
const c = schema.bankCharges;
const p = schema.statementPayments;
const uuid = z.string().uuid();
const day = z.string().refine((s) => validDate(s) === s);

function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  if (err instanceof z.ZodError) return { ok: false, error: "Something in there isn't right. Check it and try again." };
  console.error(err);
  return { ok: false, error: "Couldn't save. Try again." };
}

async function theirs(id: string) {
  const user = await assertUser("member");
  const [card] = await db.select({ id: a.id, closingDay: a.closingDay }).from(a).where(and(eq(a.id, uuid.parse(id)), theirCard(user.id)));
  if (!card) throw new AuthError(403, "Only whoever's card it is can do that.");
  return { user, card };
}

/** The day of the month a card's statement closes. Null: nobody pays it back any more. What was said about its charges stays. */
export async function setClosingDay(accountId: string, closingDay: number | null): Promise<Result> {
  try {
    const { card } = await theirs(accountId);
    const to = z.number().int().min(1).max(31).nullable().parse(closingDay);
    await db.transaction(async (tx) => {
      await tx.update(a).set({ closingDay: to }).where(eq(a.id, card.id));
      if (to === null || card.closingDay === null) return;
      // What was paid goes along to the same month's statement.
      const paid = await tx.delete(p).where(eq(p.accountId, card.id)).returning();
      if (paid.length) await tx.insert(p).values(paid.map((x) => ({ ...x, closes: movedTo(x.closes, card.closingDay!, to) })));
    });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

const mine = (userId: string) => sql`exists (select 1 from bank_accounts b where b.id = "bank_charges"."account_id" and b.kind = 'card' and b.holder_id = ${userId} and b.closing_day is not null)`;

/** How much of these someone pays for themselves: an amount, all of it, or null for what goes without saying. */
export async function keep(ids: string[], kept: number | "all" | null): Promise<Result<{ was: Was }>> {
  try {
    const user = await assertUser("member");
    const list = z.array(uuid).min(1).max(500).parse(ids);
    const to = z.union([z.number().int(), z.literal("all"), z.null()]).parse(kept);
    const rows = await db.select({ id: c.id, cents: c.amountCents, kept: c.keptCents }).from(c).where(and(inArray(c.id, list), mine(user.id)));
    if (rows.length === 0) throw new AuthError(403, "Only whoever's card it is can do that.");
    await db.transaction(async (tx) => {
      for (const x of rows) await tx.update(c).set({ keptCents: to === null ? null : keptOf(x.cents, to === "all" ? x.cents : to) }).where(eq(c.id, x.id));
    });
    refresh();
    return { ok: true, was: rows.map(({ id, kept: k }) => ({ id, kept: k })) };
  } catch (err) {
    return fail(err);
  }
}

/** Everything bought on a trip, on whichever statement it is. */
export async function keepTrip(accountId: string, from: string, to: string): Promise<Result<{ was: Was; cents: number }>> {
  try {
    const { card } = await theirs(accountId);
    const [first, last] = [day.parse(from), day.parse(to)].sort() as [string, string];
    const rows = await db
      .select({ id: c.id, cents: c.amountCents, kept: c.keptCents })
      .from(c)
      .where(and(eq(c.accountId, card.id), gte(c.date, first), lte(c.date, last), or(isNull(c.keptCents), sql`${c.keptCents} <> ${c.amountCents}`), not(sql`(${c.kind} = 'transfer' and ${c.amountCents} < 0)`)));
    if (rows.length === 0) return { ok: false, error: "Nothing was bought on this card then, or it's all yours already." };
    await db.update(c).set({ keptCents: sql`${c.amountCents}` }).where(
      inArray(
        c.id,
        rows.map((x) => x.id),
      ),
    );
    refresh();
    return { ok: true, was: rows.map(({ id, kept }) => ({ id, kept })), cents: rows.reduce((s, x) => s + x.cents, 0) };
  } catch (err) {
    return fail(err);
  }
}

/** Undo: exactly what was said before. */
export async function putBack(was: Was): Promise<Result> {
  try {
    const user = await assertUser("member");
    const list = z.array(z.object({ id: uuid, kept: z.number().int().nullable() })).min(1).max(5000).parse(was);
    await db.transaction(async (tx) => {
      for (const x of list) await tx.update(c).set({ keptCents: x.kept }).where(and(eq(c.id, x.id), mine(user.id)));
    });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

const Paid = z.object({ accountId: uuid, closes: day, cents: z.number().int().positive().max(100_000_000), date: day, /** The money coming in, if it was seen. */ chargeId: uuid.nullable() });
export type PaidInput = z.infer<typeof Paid>;

/** Writes down that a statement was paid back. Nobody is told. */
export async function payStatement(raw: PaidInput): Promise<Result> {
  try {
    const v = Paid.parse(raw);
    const { user, card } = await theirs(v.accountId);
    if (v.chargeId) {
      const [own] = await db.select({ id: c.id }).from(c).innerJoin(a, eq(a.id, c.accountId)).where(and(eq(c.id, v.chargeId), eq(a.addedById, user.id)));
      if (!own) throw new AuthError(403, "That payment isn't on your account.");
    }
    const { cents, date, chargeId } = v;
    await db.insert(p).values({ accountId: card.id, closes: v.closes, cents, date, chargeId }).onConflictDoUpdate({ target: [p.accountId, p.closes], set: { cents, date, chargeId } });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Not paid back after all. Returns what it was, so Undo can put it back. */
export async function unpayStatement(accountId: string, closes: string): Promise<Result<{ was: PaidInput }>> {
  try {
    const { card } = await theirs(accountId);
    const [gone] = await db.delete(p).where(and(eq(p.accountId, card.id), eq(p.closes, day.parse(closes)))).returning();
    if (!gone) return { ok: false, error: "That one isn't marked as paid." };
    refresh();
    return { ok: true, was: { accountId: gone.accountId, closes: gone.closes, cents: gone.cents, date: gone.date, chargeId: gone.chargeId } };
  } catch (err) {
    return fail(err);
  }
}
