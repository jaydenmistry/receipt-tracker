import "server-only";
import { and, asc, desc, eq, inArray, not, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { notTheirOwn } from "@/lib/bank";
import { guessStore } from "@/lib/bank/describe";
import { closesOn, keptOf, opensOn } from "@/lib/bank/statements";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { groupBy } from "@/lib/group-by";
import { visibleTo } from "@/lib/receipts/access";
import { addDays } from "@/lib/receipts/derive";
import { todayIso } from "@/lib/receipts/extract";
import { loadPeople, loadSplits, splitInput } from "@/lib/split";
import { payTogether } from "@/lib/split/choices";
import { shareOut, userWho, whoPays, type Who } from "@/lib/split/shares";

/**
 * Card statements someone else pays back, like a student's parents: every
 * charge on one is theirs to pay unless its holder keeps it, or part of it.
 * All of this is only for whoever the card belongs to. What they keep, and who
 * else was in on something, is never shown to anyone else, not even on the PDF
 * they pass on.
 */

const a = schema.bankAccounts;
const c = schema.bankCharges;
const m = schema.chargeMatches;
const p = schema.statementPayments;
const r = schema.receipts;

export interface StatementLine {
  id: string;
  /** The day it was bought. */
  date: string;
  store: string;
  /** As the bank prints it. */
  description: string;
  cents: number;
  /** How much of it isn't paid back. */
  kept: number;
  /** What that is until they say: what others on its receipt owe them already. */
  usual: number;
  /** Who those are. */
  others: string[];
  receiptId: string | null;
}

/** A charge that can be left out with a trip. */
export type TripLine = Pick<StatementLine, "id" | "date" | "store" | "cents" | "kept"> & {
  /** The statement it's on, if it isn't the one being looked at. */
  other?: { closes: string; paid: boolean };
};

export interface Statement {
  opens: string;
  closes: string;
  /** More charges can still come. */
  open: boolean;
  /** Newest first. */
  lines: StatementLine[];
  charged: number;
  kept: number;
  paid: { cents: number; date: string } | null;
}
/** What it comes to for whoever pays it back. */
export const toPayBack = (s: Pick<Statement, "charged" | "kept">): number => s.charged - s.kept;

export interface CardStatements {
  id: string;
  name: string;
  closingDay: number;
  /** Newest first. */
  statements: Statement[];
}

/** Nobody else's, whatever their role. */
export const theirCard = (userId: string): SQL => and(eq(a.kind, "card"), eq(a.holderId, userId), eq(a.onlyRefunds, false))!;

/** For a charge: it's on a card of theirs that someone pays back. */
export const onTheirCard = (userId: string): SQL => sql`exists (select 1 from bank_accounts b where b.id = "bank_charges"."account_id" and b.kind = 'card' and b.holder_id = ${userId} and b.closing_day is not null)`;

/** How much of a charge someone pays for themselves: an amount, all of it, or null for what goes without saying. */
export const KeptInput = z.union([z.number().int(), z.literal("all"), z.null()]);
export type Kept = z.infer<typeof KeptInput>;

/** Writes that down for charges on their own card, and passes over any others. Returns what was said before. */
export async function sayKept(userId: string, said: ReadonlyMap<string, Kept>): Promise<{ id: string; kept: number | null }[]> {
  const rows = await db
    .select({ id: c.id, cents: c.amountCents, kept: c.keptCents })
    .from(c)
    .where(and(inArray(c.id, [...said.keys()]), onTheirCard(userId)));
  await db.transaction(async (tx) => {
    for (const x of rows) {
      const to = said.get(x.id) ?? null;
      await tx.update(c).set({ keptCents: to === null ? null : keptOf(x.cents, to === "all" ? x.cents : to) }).where(eq(c.id, x.id));
    }
  });
  return rows.map(({ id, kept }) => ({ id, kept }));
}

/** Cards of theirs, for setting this up. */
export const theirCards = (userId: string) => db.select({ id: a.id, name: a.name, closingDay: a.closingDay }).from(a).where(theirCard(userId)).orderBy(asc(a.createdAt));

export async function loadStatements(userId: string, accountId?: string): Promise<CardStatements[]> {
  const cards = (await theirCards(userId)).flatMap((x) => (x.closingDay !== null && (!accountId || x.id === accountId) ? [{ ...x, closingDay: x.closingDay }] : []));
  if (cards.length === 0) return [];
  const ids = cards.map((x) => x.id);
  const w = schema.bankWordings;
  const [charges, matched, paid, people] = await Promise.all([
    db
      .select({ id: c.id, accountId: c.accountId, date: c.date, posted: c.posted, description: c.description, cents: c.amountCents, said: c.keptCents, known: schema.merchants.name })
      .from(c)
      .leftJoin(w, eq(w.key, c.key))
      .leftJoin(schema.merchants, eq(schema.merchants.id, w.merchantId))
      // Its bill being paid isn't on it.
      .where(and(inArray(c.accountId, ids), not(sql`(${c.kind} = 'transfer' and ${c.amountCents} < 0)`)))
      .orderBy(desc(c.date), desc(c.createdAt), asc(c.id)),
    db
      .select({ chargeId: m.chargeId, id: r.id, merchantName: r.merchantName, totalCents: r.totalCents, ownerId: r.ownerId, paidById: r.paidById, splitMode: r.splitMode })
      .from(m)
      .innerJoin(c, eq(c.id, m.chargeId))
      .innerJoin(r, eq(r.id, m.receiptId))
      .where(and(inArray(c.accountId, ids), inArray(m.state, ["auto", "confirmed"]), visibleTo(userId))),
    db.select().from(p).where(inArray(p.accountId, ids)),
    loadPeople(),
  ]);

  // What others owe for it on Paying back isn't asked for twice.
  const owed = matched.filter((x) => x.paidById === userId && x.totalCents && (x.splitMode !== null || x.ownerId !== userId));
  const li = schema.lineItems;
  const byItem = owed.filter((x) => x.splitMode === "item").map((x) => x.id);
  const [splits, items] = await Promise.all([
    loadSplits(owed.filter((x) => x.splitMode !== null).map((x) => x.id)),
    byItem.length ? db.select({ id: li.id, receiptId: li.receiptId, totalCents: li.totalCents }).from(li).where(inArray(li.receiptId, byItem)) : [],
  ]);
  const everyone = [...people.values()];
  const others = new Map(
    owed.map((x) => {
      const total = x.totalCents!;
      const split = splits.get(x.id);
      const parts = split ? shareOut(splitInput({ ...x, totalCents: total }, split, items.filter((it) => it.receiptId === x.id))).parts : new Map<Who, number>([[userWho(x.ownerId ?? userId), total]]);
      const theirs = whoPays(split?.people ?? [], parts).filter((y) => y.cents !== 0 && !payTogether(everyone, y.who, userWho(userId)));
      return [x.id, { share: theirs.reduce((s, y) => s + y.cents, 0) / total, who: [...new Set(theirs.map((y) => y.who))] }] as const;
    }),
  );

  const receiptOf = new Map(matched.map((x) => [x.chargeId, x]));
  const today = todayIso(env.timezone);
  const byCard = groupBy(charges, (x) => x.accountId);
  return cards.map((card) => {
    const lines = groupBy(byCard.get(card.id) ?? [], (x) => closesOn(x.posted ?? x.date, card.closingDay));
    const closing = [...new Set([closesOn(today, card.closingDay), ...lines.keys()])].sort().reverse();
    return {
      ...card,
      statements: closing.map((closes): Statement => {
        const on = (lines.get(closes) ?? []).map((x): StatementLine => {
          const receipt = receiptOf.get(x.id);
          const theirs = receipt && others.get(receipt.id);
          const usual = keptOf(x.cents, null, Math.round(x.cents * (theirs?.share ?? 0)));
          return {
            id: x.id,
            date: x.date,
            store: receipt?.merchantName ?? x.known ?? guessStore(x.description),
            description: x.description,
            cents: x.cents,
            kept: keptOf(x.cents, x.said, usual),
            usual,
            others: theirs?.who.map((y) => people.get(y)?.short ?? "Someone") ?? [],
            receiptId: receipt?.id ?? null,
          };
        });
        const payment = paid.find((x) => x.accountId === card.id && x.closes === closes);
        return {
          opens: opensOn(closes, card.closingDay),
          closes,
          open: today <= closes,
          lines: on,
          charged: on.reduce((s, x) => s + x.cents, 0),
          kept: on.reduce((s, x) => s + x.kept, 0),
          paid: payment ? { cents: payment.cents, date: payment.date } : null,
        };
      }),
    };
  });
}

/** One statement, if it's a card of theirs. */
export async function findStatement(userId: string, accountId: string, closes: string): Promise<{ card: CardStatements; statement: Statement } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) return null;
  const [card] = await loadStatements(userId, accountId);
  const statement = card?.statements.find((s) => s.closes === closes);
  return card && statement ? { card, statement } : null;
}

export interface MoneyIn {
  chargeId: string;
  date: string;
  cents: number;
  description: string;
}

/** Money on their own checking account that's exactly what one of these came to, and came in after it closed. By closing day. */
export async function moneyFor(userId: string, statements: readonly Statement[]): Promise<Map<string, MoneyIn>> {
  const waiting = statements.filter((s) => !s.open && !s.paid && toPayBack(s) > 0);
  const out = new Map<string, MoneyIn>();
  if (waiting.length === 0) return out;
  const came = await db
    .select({ chargeId: c.id, date: c.date, cents: sql<number>`-${c.amountCents}`, description: c.description, kind: c.kind })
    .from(c)
    .innerJoin(a, eq(a.id, c.accountId))
    .where(
      and(
        eq(a.addedById, userId),
        eq(a.kind, "checking"),
        inArray(c.kind, ["income", "transfer"]),
        inArray(
          c.amountCents,
          waiting.map((s) => -toPayBack(s)),
        ),
        eq(c.ignored, false),
        eq(c.notRepayment, false),
        sql`not exists (select 1 from settlements x where x.charge_id = ${c.id})`,
        sql`not exists (select 1 from statement_payments x where x.charge_id = ${c.id})`,
      ),
    )
    .orderBy(asc(c.date));
  const rows = await notTheirOwn(userId, came);
  const taken = new Set<string>();
  // Oldest first: that's the one most likely paid by now.
  for (const s of [...waiting].reverse()) {
    const x = rows.find((y) => !taken.has(y.chargeId) && y.cents === toPayBack(s) && y.date >= s.closes && y.date <= addDays(s.closes, 90));
    if (!x) continue;
    taken.add(x.chargeId);
    out.set(s.closes, { chargeId: x.chargeId, date: x.date, cents: x.cents, description: x.description });
  }
  return out;
}
