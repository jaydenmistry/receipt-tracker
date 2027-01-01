import "server-only";
import { and, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { enqueue } from "@/lib/jobs";
import { chargedAgain, likelyRefunds, matchRefunds, type OnCard, type Waiting, WAGES, WATCHED_DAYS } from "./logic";

/**
 * Looks for the money of what went back: on the cards that are here, and on
 * refund receipts. It runs whenever charges or receipts changed (lib/bank:
 * rematch), so nothing here can come from lib/bank itself.
 */

const s = schema.sendBacks;
const c = schema.bankCharges;
const a = schema.bankAccounts;
const r = schema.receipts;
const w = schema.bankWordings;
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Q = Tx | typeof db;

/** One at a time: a slip can be filed while a refund for it is being looked for. */
export const lockReturns = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('send-backs'))`);

/** The day something was added, where the household lives. */
export const addedOn = sql<string>`(${s.createdAt} at time zone ${env.timezone})::date::text`;

/** Accounts a person may be told about by name. */
export const theirsToSee = (userId: string) => and(eq(a.onlyRefunds, false), or(eq(a.visibility, "household"), eq(a.addedById, userId)))!;

/** `account`: what its owner calls it. `whose`: for everyone else, when it's only here to notice refunds. */
export type Seen = OnCard & { accountId: string; account: string; whose: string | null; onlyRefunds: boolean };

export async function onCards(q: Q, where: SQL | undefined): Promise<Seen[]> {
  const rows = await q
    .select({
      id: c.id,
      description: c.description,
      store: schema.merchants.name,
      cents: c.amountCents,
      date: c.date,
      shared: sql<boolean>`(${a.visibility} = 'household' or ${a.onlyRefunds})`,
      ownerId: a.addedById,
      explained: sql<boolean>`exists (select 1 from charge_matches cm join receipts x on x.id = cm.receipt_id where cm.charge_id = ${c.id} and cm.state in ('auto', 'confirmed') and x.deleted_at is null)`,
      accountId: a.id,
      account: a.name,
      whose: schema.user.name,
      onlyRefunds: a.onlyRefunds,
    })
    .from(c)
    .innerJoin(a, eq(a.id, c.accountId))
    .leftJoin(schema.user, eq(schema.user.id, a.addedById))
    .leftJoin(w, eq(w.key, c.key))
    .leftJoin(schema.merchants, eq(schema.merchants.id, w.merchantId))
    .where(where)
    .orderBy(c.date, c.id);
  return rows.map((x) => ({ ...x, cents: Math.abs(x.cents) }));
}

/** Money that came in on a card. On a checking account the bank doesn't always call it a refund. */
export const cameBack = (since: string) =>
  and(
    lt(c.amountCents, 0),
    inArray(c.kind, ["refund", "income"]),
    gte(c.date, since),
    sql`${c.description} !~* ${WAGES}`,
    // For another return already, or the same money as a refund receipt that was.
    sql`not exists (select 1 from send_backs x where x.deleted_at is null and ${c.id} = any(x.refund_charge_ids))`,
    sql`not exists (select 1 from charge_matches cm join send_backs x on x.refund_receipt_id = cm.receipt_id where cm.charge_id = ${c.id} and cm.state in ('auto', 'confirmed') and x.deleted_at is null)`,
  );

export const boughtSince = (since: string) => and(gt(c.amountCents, 0), eq(c.kind, "purchase"), gte(c.date, since));

/** Receipts that say money came back, unless the card has it too. */
export async function refundReceipts(q: Q, since: string): Promise<OnCard[]> {
  const rows = await q
    .select({ id: r.id, store: r.merchantName, cents: r.totalCents, date: r.purchaseDate, shared: sql<boolean>`${r.visibility} = 'household'`, ownerId: r.uploadedById })
    .from(r)
    .where(
      and(
        isNull(r.deletedAt),
        inArray(r.status, ["filed", "needs_review"]),
        isNotNull(r.merchantName),
        lt(r.totalCents, 0),
        gte(r.purchaseDate, since),
        sql`not exists (select 1 from charge_matches cm where cm.receipt_id = "receipts"."id" and cm.state in ('auto', 'confirmed'))`,
        sql`not exists (select 1 from send_backs x where x.deleted_at is null and x.refund_receipt_id = "receipts"."id")`,
      ),
    );
  return rows.map((x) => ({ ...x, description: x.store!, cents: -x.cents!, date: x.date! }));
}

export const waitingCols = { id: s.id, store: s.store, expectedCents: s.expectedCents, droppedOn: s.droppedOn, addedOn, addedById: s.addedById, not: s.notRefundIds };
/** A day before the first of these went: no refund for any of them is older. */
export const since = (list: readonly Pick<Waiting, "droppedOn" | "addedOn">[]) => {
  const first = list.map((x) => x.droppedOn ?? x.addedOn).sort()[0]!;
  return new Date(Date.parse(`${first}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
};

/** Settles what was refunded, asks about what may be a refund, and notices what was charged again after that. */
export async function findRefunds(): Promise<void> {
  const news = await db.transaction(async (tx) => {
    await lockReturns(tx);
    const out: { id: string; about: "refunded" | "found" | "again" }[] = [];

    const open = await tx.select({ ...waitingCols, maybeChargeId: s.maybeChargeId }).from(s).where(and(isNull(s.deletedAt), isNull(s.outcome), eq(s.asksWhich, false), isNotNull(s.store)));
    if (open.length) {
      const from = since(open);
      const refunds = await onCards(tx, cameBack(from));
      // Cards first, then receipts for what's left: the same refund can be on both, and isn't to be added up.
      const cards = matchRefunds(open, refunds);
      const papers = matchRefunds(
        open.filter((x) => !cards.has(x.id)),
        await refundReceipts(tx, from),
      );
      for (const [found, card] of [
        [cards, true],
        [papers, false],
      ] as const) {
        for (const [id, parts] of found) {
          // A receipt says it all on its own, or it isn't the one.
          if (!card && parts.length > 1) continue;
          await settle(tx, id, { cents: parts.reduce((n, x) => n + x.cents, 0), on: parts.map((x) => x.date).sort().at(-1)!, chargeIds: card ? parts.map((x) => x.id) : [], receiptId: card ? null : parts[0]!.id, byId: null });
          out.push({ id, about: "refunded" });
        }
      }
      const taken = new Set([...cards.values()].flat().map((x) => x.id));
      const left = open.filter((x) => !cards.has(x.id) && !out.some((y) => y.id === x.id));
      const likely = likelyRefunds(left, refunds.filter((x) => !taken.has(x.id)));
      for (const x of left) {
        const maybe = likely.get(x.id)?.id ?? null;
        if (maybe === x.maybeChargeId) continue;
        await tx.update(s).set({ maybeChargeId: maybe, updatedAt: new Date() }).where(eq(s.id, x.id));
        if (maybe) out.push({ id: x.id, about: "found" });
      }
    }

    const watched = await tx
      .select({ id: s.id, store: s.store, refundedCents: s.refundedCents, refundedOn: s.closedOn, chargeId: s.chargeId, addedById: s.addedById })
      .from(s)
      .where(and(isNull(s.deletedAt), eq(s.outcome, "refunded"), isNull(s.againChargeId), isNull(s.againSettledAt), isNotNull(s.store), isNotNull(s.refundedCents), sql`${s.closedOn} > current_date - ${WATCHED_DAYS + 30}::int`));
    if (watched.length) {
      const first = watched.map((x) => x.refundedOn!).sort()[0]!;
      const bought = await onCards(tx, boughtSince(new Date(Date.parse(`${first}T00:00:00Z`) - 120 * 86_400_000).toISOString().slice(0, 10)));
      const used = new Set<string>();
      for (const x of watched) {
        const again = chargedAgain({ ...x, refundedOn: x.refundedOn! }, bought.filter((y) => !used.has(y.id)));
        if (!again) continue;
        used.add(again.id);
        await tx.update(s).set({ againChargeId: again.id, updatedAt: new Date() }).where(eq(s.id, x.id));
        out.push({ id: x.id, about: "again" });
      }
    }
    return out;
  });
  for (const x of news) await enqueue("notify", { kind: "send_back", about: x.about, sendBackId: x.id });
}

/** The money is back. `byId`: who said so, or nobody when it was seen. */
export async function settle(tx: Tx, id: string, x: { cents: number | null; on: string; chargeIds: string[]; receiptId: string | null; byId: string | null }): Promise<void> {
  await tx
    .update(s)
    .set({ outcome: "refunded", closedOn: x.on, closedById: x.byId, refundedCents: x.cents, refundChargeIds: x.chargeIds, refundReceiptId: x.receiptId, maybeChargeId: null, quietUntil: null, updatedAt: new Date() })
    .where(eq(s.id, id));
}

/** After something changed: look again, without failing whatever changed it. */
export async function lookForRefunds(): Promise<void> {
  try {
    await findRefunds();
  } catch (err) {
    console.error("looking for refunds failed", err);
  }
}
