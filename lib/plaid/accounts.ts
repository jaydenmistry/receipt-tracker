import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { BankAccount, BankConnection, OfferedAccount } from "@/lib/db/schema";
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

/** An account of theirs with the same number. */
export async function sameAccount(userId: string, x: OfferedAccount, q: Pick<typeof db, "select"> = db): Promise<BankAccount | null> {
  if (!x.last4) return null;
  const rows = await q.select().from(a).where(and(eq(a.kind, x.kind), sql`${x.last4} = any(${a.last4s})`, sql`(${a.addedById} = ${userId} or (${a.visibility} = 'household' and ${a.holderId} = ${userId}))`));
  return rows.find((r) => r.connectionId) ?? rows[0] ?? null;
}

/** Has one bring in its charges from here on: into the card or account it already is, or a new one. `from`: the first day of them. */
export async function attach(tx: Tx, connection: Pick<BankConnection, "id" | "userId">, x: OfferedAccount & { shared: boolean }, here: BankAccount | null, from: string): Promise<void> {
  const today = todayIso();
  const { id: connectionId, userId } = connection;
  let accountId: string;
  if (here) {
    // Its name, sharing and past charges stay as they are.
    accountId = here.id;
    await tx.update(a).set({ connectionId, feedId: x.id }).where(eq(a.id, here.id));
  } else {
    const visibility = x.kind === "card" || x.shared ? "household" : "private";
    accountId = (await tx.insert(a).values({ kind: x.kind, name: x.name, last4s: x.last4 ? [x.last4] : [], holderId: userId, visibility, addedById: userId, connectionId, feedId: x.id }).returning({ id: a.id }))[0]!.id;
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
    const ask: OfferedAccount[] = [];
    let added = false;
    for (const x of seen.filter((y) => !known.has(y.id))) {
      const same = await sameAccount(now.userId, x, tx);
      // Coming in through another connection already.
      if (same?.connectionId && same.connectionId !== now.id) continue;
      // Two accounts there can end in the same digits.
      const here = same && !(same.feedId && same.connectionId === now.id && there.has(same.feedId)) ? same : null;
      if (!here && x.kind === "card") {
        ask.push(x);
        continue;
      }
      await attach(tx, now, { ...x, name: tidyMerchantName(x.name).slice(0, 60) || x.name, shared: false }, here, oldest?.from ?? todayIso());
      added = true;
    }
    if (added || JSON.stringify(ask) !== JSON.stringify(now.offered)) await tx.update(k).set({ offered: ask, ...(added ? { cursor: null } : {}) }).where(eq(k.id, now.id));
    return added;
  });
}
