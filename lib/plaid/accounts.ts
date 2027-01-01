import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { BankAccount, BankConnection, OfferedAccount } from "@/lib/db/schema";
import { addDays } from "@/lib/receipts/derive";
import { tidyMerchantName } from "@/lib/merchants";
import { todayIso } from "@/lib/receipts/extract";
import { getAccounts, type PlaidAccount } from "./client";

/** The accounts at a connected bank, and which cards and accounts they are here. */

const k = schema.bankConnections;
const a = schema.bankAccounts;
const c = schema.bankCharges;
const i = schema.bankImports;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Cards, and checking and savings accounts. Nothing else has charges to compare with receipts. */
export const offer = (x: PlaidAccount): OfferedAccount[] => {
  const kind = x.type === "credit" ? "card" : x.type === "depository" ? "checking" : null;
  const plain = kind === "card" ? "Card" : x.subtype === "savings" ? "Savings" : "Checking";
  return kind ? [{ id: x.account_id, name: (x.name || x.official_name || plain).slice(0, 60), last4: /^\d{4}$/.test(x.mask ?? "") ? x.mask! : null, kind }] : [];
};

/** From only noticing refunds to everything: what wasn't kept until now is fetched once more. A card's charges are everyone's to see. */
export async function bringInAll(userId: string, accountId: string): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [x] = await tx.select().from(a).where(and(eq(a.id, accountId), eq(a.addedById, userId), eq(a.onlyRefunds, true))).for("update");
    if (!x?.connectionId) return null;
    const visibility = x.kind === "card" ? "household" : "private";
    await tx.update(a).set({ onlyRefunds: false, visibility }).where(eq(a.id, x.id));
    for (const n of visibility === "household" ? x.last4s : []) await tx.update(a).set({ last4s: sql`array_remove(${a.last4s}, ${n})` }).where(and(ne(a.id, x.id), eq(a.visibility, "household")));
    await tx.update(i).set({ fromDate: addDays(todayIso(), -30) }).where(and(eq(i.accountId, x.id), eq(i.source, "feed")));
    await tx.update(k).set({ cursor: null }).where(eq(k.id, x.connectionId));
    return x.connectionId;
  });
}

/** An account of theirs with the same number. */
export async function sameAccount(userId: string, x: OfferedAccount, q: Pick<typeof db, "select"> = db): Promise<BankAccount | null> {
  if (!x.last4) return null;
  const rows = await q.select().from(a).where(and(eq(a.kind, x.kind), sql`${x.last4} = any(${a.last4s})`, sql`(${a.addedById} = ${userId} or (${a.visibility} = 'household' and ${a.holderId} = ${userId}))`));
  return rows.find((r) => r.connectionId) ?? rows[0] ?? null;
}

/** Refunds are looked for this far back: what they're for may have gone weeks ago. */
const REFUND_DAYS = 90;

/** Has one bring in its charges from here on: into the card or account it already is, or a new one. `from`: the first day of them. */
export async function attach(tx: Tx, connection: Pick<BankConnection, "id" | "userId">, x: OfferedAccount & { shared: boolean; onlyRefunds: boolean }, was: BankAccount | null, since: string): Promise<void> {
  const today = todayIso();
  // One that everybody sees the charges of stays as it is, next to the one that's only for refunds.
  const here = x.onlyRefunds && was && !was.onlyRefunds ? null : was;
  const from = x.onlyRefunds ? addDays(today, -REFUND_DAYS) : since;
  const visibility = !x.onlyRefunds && (x.kind === "card" || x.shared) ? "household" : "private";
  const { id: connectionId, userId } = connection;
  let accountId: string;
  if (here) {
    // Its name, sharing and past charges stay as they are, unless it only noticed refunds and now they want all of it.
    accountId = here.id;
    await tx.update(a).set({ connectionId, feedId: x.id, ...(here.onlyRefunds && !x.onlyRefunds ? { onlyRefunds: false, visibility } : {}) }).where(eq(a.id, here.id));
  } else {
    accountId = (await tx.insert(a).values({ kind: x.kind, name: x.name, last4s: x.last4 ? [x.last4] : [], holderId: userId, visibility, addedById: userId, connectionId, feedId: x.id, onlyRefunds: x.onlyRefunds }).returning({ id: a.id }))[0]!.id;
    // A number belongs to one shared card.
    if (x.last4 && visibility === "household") await tx.update(a).set({ last4s: sql`array_remove(${a.last4s}, ${x.last4})` }).where(and(ne(a.id, accountId), eq(a.visibility, "household")));
  }
  // Charges another connection brought in are matched up again, not doubled.
  await tx.update(c).set({ fingerprint: sql`'was-' || ${c.fingerprint}` }).where(and(eq(c.accountId, accountId), sql`${c.fingerprint} like 'plaid|%'`));
  const [range] = await tx.select({ id: i.id }).from(i).where(and(eq(i.accountId, accountId), eq(i.source, "feed")));
  if (range) await tx.update(i).set({ fromDate: sql`least(${i.fromDate}, ${from})`, toDate: today }).where(eq(i.id, range.id));
  else await tx.insert(i).values({ accountId, uploadedById: userId, fromDate: from, toDate: today, added: 0, source: "feed" });
}

/**
 * Accounts they've let Plaid see since the bank was set up, usually by
 * changing it on the bank's own website. A checking or savings account is
 * brought in by itself, only for them to see, as far back as the others there.
 * A card is asked about first: everyone in the household sees its charges.
 * So is anything at a bank that was connected only to notice refunds.
 * Plaid can also give an account another id, which carries on where it was.
 * Returns whether any came in: then everything has to be fetched once more,
 * because charges it has handed out already don't come again.
 */
export async function pickUp(connection: BankConnection, token: string): Promise<boolean> {
  const seen = (await getAccounts(token)).accounts.flatMap(offer);
  const there = new Set(seen.map((x) => x.id));
  return db.transaction(async (tx) => {
    const [now] = await tx.select().from(k).where(eq(k.id, connection.id)).for("update");
    if (!now || now.status === "setup") return false;
    const ours = await tx.select().from(a).where(eq(a.connectionId, now.id));
    const known = new Set([...ours.map((x) => x.feedId), ...now.leftOut]);
    const [oldest] = await tx.select({ from: sql<string | null>`min(${i.fromDate})::text` }).from(i).innerJoin(a, eq(a.id, i.accountId)).where(and(eq(a.connectionId, now.id), eq(i.source, "feed")));
    const quiet = now.forRefunds || (ours.length > 0 && ours.every((x) => x.onlyRefunds));
    const ask: OfferedAccount[] = [];
    let added = false;
    for (const x of seen.filter((y) => !known.has(y.id))) {
      const same = await sameAccount(now.userId, x, tx);
      // Coming in through another connection already.
      if (same?.connectionId && same.connectionId !== now.id) continue;
      // Two accounts there can end in the same digits.
      const here = same && !(same.feedId && same.connectionId === now.id && there.has(same.feedId)) ? same : null;
      if (!here && (x.kind === "card" || quiet)) {
        ask.push(x);
        continue;
      }
      await attach(tx, now, { ...x, name: tidyMerchantName(x.name).slice(0, 60) || x.name, shared: false, onlyRefunds: here?.onlyRefunds ?? false }, here, oldest?.from ?? todayIso());
      added = true;
    }
    if (added || JSON.stringify(ask) !== JSON.stringify(now.offered)) await tx.update(k).set({ offered: ask, ...(added ? { cursor: null } : {}) }).where(eq(k.id, now.id));
    return added;
  });
}
