import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";
import { type AccountKind, type ChargeKind, guessStore } from "@/lib/bank/describe";
import { LATEST, matchCharges, type MatchCharge, type MatchReceipt, pairKey, type Proposal } from "@/lib/bank/match";
import { type CameIn, fromOthers } from "@/lib/bank/own";
import { db, schema } from "@/lib/db";
import type { BankAccount } from "@/lib/db/schema";
import { canSee, sharedWith, visibleTo } from "@/lib/receipts/access";
import { type SentItem, titleOf } from "@/lib/send-backs/logic";
import { lookForRefunds } from "@/lib/send-backs/money";

const a = schema.bankAccounts;
const c = schema.bankCharges;
const m = schema.chargeMatches;
const r = schema.receipts;

const UUID = /^[0-9a-f-]{36}$/i;

/** Household accounts are everyone's to see; a private one exists only for whoever added it. One that's only here to notice refunds (lib/send-backs) has no charges to show anybody. */
export function accountSeenBy(userId: string): SQL {
  return and(eq(a.onlyRefunds, false), or(eq(a.visibility, "household"), eq(a.addedById, userId)))!;
}
/** To change or remove: also the ones of theirs that are only here to notice refunds. */
const theirs = (userId: string): SQL => or(accountSeenBy(userId), and(eq(a.onlyRefunds, true), eq(a.addedById, userId)))!;

export interface AccountView {
  id: string;
  kind: AccountKind;
  name: string;
  last4s: string[];
  holderId: string | null;
  holderName: string | null;
  visibility: "household" | "private";
  mine: boolean;
  charges: number;
  /** Its charges arrive by themselves. */
  connected: boolean;
  /** It's only here to notice refunds. */
  onlyRefunds: boolean;
  uploads: { id: string; from: string; to: string; added: number; at: Date }[];
}

/** `all`: in Settings, with the ones that only notice refunds. */
export async function listAccounts(userId: string, all = false): Promise<AccountView[]> {
  const i = schema.bankImports;
  const [rows, uploads] = await Promise.all([
    db
      .select({ account: a, holderName: schema.user.name, charges: sql<number>`(select count(*)::int from bank_charges x where x.account_id = ${a.id})` })
      .from(a)
      .leftJoin(schema.user, eq(schema.user.id, a.holderId))
      .where(all ? theirs(userId) : accountSeenBy(userId))
      .orderBy(asc(a.kind), asc(a.createdAt)),
    db.select().from(i).orderBy(desc(i.createdAt)),
  ]);
  return rows.map(({ account: x, holderName, charges }) => ({
    id: x.id,
    kind: x.kind as AccountKind,
    name: x.name,
    last4s: x.last4s,
    holderId: x.holderId,
    holderName,
    visibility: x.visibility as "household" | "private",
    mine: x.addedById === userId,
    charges,
    connected: x.connectionId !== null,
    onlyRefunds: x.onlyRefunds,
    uploads: uploads.filter((u) => u.accountId === x.id && u.source === "file").map((u) => ({ id: u.id, from: u.fromDate, to: u.toDate, added: u.added, at: u.createdAt })),
  }));
}

/** The days a connection brought in for an account: a file's charges from then are here already. */
export async function feedDays(accountId: string): Promise<{ from: string; to: string } | null> {
  const i = schema.bankImports;
  const [x] = await db.select({ from: i.fromDate, to: i.toDate }).from(i).where(and(eq(i.accountId, accountId), eq(i.source, "feed")));
  return x ?? null;
}

/** An account this person can see, or null. */
export async function getAccount(userId: string, id: string): Promise<BankAccount | null> {
  if (!UUID.test(id)) return null;
  const [x] = await db.select().from(a).where(and(eq(a.id, id), theirs(userId)));
  return x ?? null;
}

/** Card numbers on receipts this person can see that no card has claimed yet, most used first. */
export async function unclaimedNumbers(userId: string): Promise<{ last4: string; brand: string | null; receipts: number }[]> {
  const brand = sql<string | null>`mode() within group (order by ${r.cardBrand})`;
  const n = sql<number>`count(*)::int`;
  const rows = await db
    .select({ last4: r.cardLast4, brand, receipts: n })
    .from(r)
    .where(and(visibleTo(userId), isNotNull(r.cardLast4), sql`not exists (select 1 from bank_accounts x where ${r.cardLast4} = any(x.last4s) and not x.only_refunds)`))
    .groupBy(r.cardLast4)
    .orderBy(desc(n));
  return rows.map((x) => ({ ...x, last4: x.last4! }));
}

/** What each card number is called, for receipts. */
export async function cardNames(userId: string): Promise<Map<string, string>> {
  const rows = await db.select({ name: a.name, last4s: a.last4s }).from(a).where(accountSeenBy(userId));
  return new Map(rows.flatMap((x) => x.last4s.map((n) => [n, x.name] as const)));
}

/** Whose card a number on a receipt is. Only shared cards: a receipt shows who paid. */
export async function cardHolder(last4: string | null, q: Pick<typeof db, "select"> = db): Promise<string | null> {
  if (!last4) return null;
  const [x] = await q
    .select({ id: a.holderId })
    .from(a)
    .innerJoin(schema.user, and(eq(schema.user.id, a.holderId), eq(schema.user.disabled, false)))
    .where(and(eq(a.visibility, "household"), sql`${last4} = any(${a.last4s})`))
    .limit(1);
  return x?.id ?? null;
}

// ─── Charges ─────────────────────────────────────────────────────────────────

/** Leaves out what came from another checking or savings account of theirs: nobody paid them that. */
export async function notTheirOwn<T extends CameIn>(userId: string, rows: T[]): Promise<T[]> {
  if (rows.length === 0) return rows;
  const theirs = and(eq(a.addedById, userId), eq(a.kind, "checking"));
  const [accounts, outs] = await Promise.all([
    db.select({ last4s: a.last4s }).from(a).where(theirs),
    db
      .select({ date: c.date, cents: c.amountCents })
      .from(c)
      .innerJoin(a, eq(a.id, c.accountId))
      .where(
        and(
          theirs,
          inArray(
            c.amountCents,
            rows.map((x) => x.cents),
          ),
        ),
      ),
  ]);
  return fromOthers(rows, outs, new Set(accounts.flatMap((x) => x.last4s)));
}

export const VIEWS = ["missing", "check", "matched", "aside"] as const;
export type View = (typeof VIEWS)[number];

export interface ChargeView {
  id: string;
  accountId: string;
  account: string;
  date: string;
  description: string;
  /** The store, as well as it's known. */
  store: string;
  cents: number;
  kind: ChargeKind;
  ignored: boolean;
  /** The receipt it belongs to, or might. `null` receipt with a state: one this person can't see. */
  state: "auto" | "suggested" | "confirmed" | null;
  part: boolean;
  receipt: { id: string; store: string | null; date: string | null; cents: number | null } | null;
  /** It's the refund for something that went back (lib/send-backs). "private": someone keeps that to themselves. */
  back: { id: string; title: string } | "private" | null;
}

/** The receipt a charge is matched to, or might be. Deleted receipts don't count. */
const matchOf = (userId: string) => sql`left join lateral (
  select cm.state, cm.part, ${r.id} as receipt_id, ${r.merchantName} as receipt_store, ${r.purchaseDate}::text as receipt_date, ${r.totalCents} as receipt_cents, ${visibleTo(userId)} as seen
  from charge_matches cm join ${r} on ${r.id} = cm.receipt_id
  where cm.charge_id = ${c.id} and cm.state <> 'refused' and ${r.deletedAt} is null
  order by (cm.state = 'suggested'), cm.created_at limit 1) mt on true
  left join lateral (
  select sb.id as back_id, sb.store as back_store, sb.items as back_items, (sb.visibility = 'household' or sb.added_by_id = ${userId}) as back_seen
  from send_backs sb where sb.deleted_at is null and ${c.id} = any(sb.refund_charge_ids) limit 1) bt on true`;

const viewSql = sql`case
  when ${c.ignored} or ${c.kind} not in ('purchase', 'refund') then 'aside'
  when mt.state in ('auto', 'confirmed') or bt.back_id is not null then 'matched'
  when mt.state = 'suggested' and mt.seen then 'check'
  else 'missing' end`;

interface Raw extends Record<string, unknown> {
  id: string;
  account_id: string;
  account: string;
  date: string;
  description: string;
  key: string;
  cents: number;
  kind: string;
  ignored: boolean;
  state: ChargeView["state"];
  part: boolean | null;
  receipt_id: string | null;
  receipt_store: string | null;
  receipt_date: string | null;
  receipt_cents: number | null;
  seen: boolean | null;
  back_id: string | null;
  back_store: string | null;
  back_items: SentItem[] | null;
  back_seen: boolean | null;
}

async function charges(userId: string, where: SQL, limit: number): Promise<ChargeView[]> {
  const res = await db.execute<Raw>(sql`
    select ${c.id} as id, ${a.id} as account_id, ${a.name} as account, ${c.date}::text as date, ${c.description} as description, ${c.key} as key,
      ${c.amountCents} as cents, ${c.kind} as kind, ${c.ignored} as ignored, mt.*, bt.*
    from ${c} join ${a} on ${a.id} = ${c.accountId} ${matchOf(userId)}
    where ${accountSeenBy(userId)} and ${where}
    order by ${c.date} desc, ${c.createdAt} desc, ${c.id} limit ${limit}`);
  const keys = [...new Set(res.rows.map((x) => x.key))];
  const w = schema.bankWordings;
  const known = keys.length
    ? new Map((await db.select({ key: w.key, name: schema.merchants.name }).from(w).innerJoin(schema.merchants, eq(schema.merchants.id, w.merchantId)).where(inArray(w.key, keys))).map((x) => [x.key, x.name]))
    : new Map<string, string>();
  return res.rows.map((x) => {
    const seen = x.state !== null && x.seen === true;
    return {
      id: x.id,
      accountId: x.account_id,
      account: x.account,
      date: x.date,
      description: x.description,
      store: known.get(x.key) ?? guessStore(x.description),
      cents: x.cents,
      kind: x.kind as ChargeKind,
      ignored: x.ignored,
      // A guess at someone's private receipt isn't mentioned to anyone else.
      state: x.state === "suggested" && !seen ? null : x.state,
      part: x.part ?? false,
      receipt: seen ? { id: x.receipt_id!, store: x.receipt_store, date: x.receipt_date, cents: x.receipt_cents } : null,
      back: x.back_id === null ? null : x.back_seen ? { id: x.back_id, title: titleOf({ store: x.back_store, items: x.back_items ?? [] }) } : "private",
    };
  });
}

export async function listCharges(userId: string, view: View, opts: { account?: string | null; limit?: number } = {}): Promise<ChargeView[]> {
  return charges(userId, and(sql`${viewSql} = ${view}`, opts.account ? eq(c.accountId, opts.account) : undefined)!, opts.limit ?? 100);
}

export async function getCharge(userId: string, id: string): Promise<ChargeView | null> {
  return UUID.test(id) ? ((await charges(userId, eq(c.id, id), 1))[0] ?? null) : null;
}

export async function chargeCounts(userId: string, account?: string | null): Promise<Record<View, number>> {
  const res = await db.execute<{ view: View; n: number }>(sql`
    select ${viewSql} as view, count(*)::int as n from ${c} join ${a} on ${a.id} = ${c.accountId} ${matchOf(userId)}
    where ${accountSeenBy(userId)} ${account ? sql`and ${c.accountId} = ${account}` : sql``} group by 1`);
  const by = new Map(res.rows.map((x) => [x.view, x.n]));
  return Object.fromEntries(VIEWS.map((v) => [v, by.get(v) ?? 0])) as Record<View, number>;
}

/** The charges matched to a receipt, on accounts this person can see. */
export async function receiptCharges(userId: string, receiptId: string) {
  return db
    .select({ id: c.id, date: c.date, cents: c.amountCents, description: c.description, account: a.name })
    .from(m)
    .innerJoin(c, eq(c.id, m.chargeId))
    .innerJoin(a, eq(a.id, c.accountId))
    .where(and(eq(m.receiptId, receiptId), inArray(m.state, ["auto", "confirmed"]), accountSeenBy(userId)))
    .orderBy(c.date);
}

/** Paid with a card whose uploads cover that day, yet no charge fits. */
export function unchargedWhere(userId: string): SQL {
  return and(
    visibleTo(userId),
    inArray(r.status, ["filed", "needs_review"]),
    isNotNull(r.totalCents),
    sql`${r.totalCents} <> 0`,
    sql`exists (select 1 from bank_accounts x join bank_imports i on i.account_id = x.id
      where ${r.cardLast4} = any(x.last4s) and not x.only_refunds and (x.visibility = 'household' or x.added_by_id = ${userId}) and ${r.purchaseDate} between i.from_date and i.to_date - ${LATEST}::int)`,
    sql`not exists (select 1 from charge_matches cm where cm.receipt_id = ${r.id} and cm.state in ('auto', 'confirmed'))`,
  )!;
}

export async function listUncharged(userId: string) {
  return db.select({ id: r.id, store: r.merchantName, date: r.purchaseDate, cents: r.totalCents, last4: r.cardLast4 }).from(r).where(unchargedWhere(userId)).orderBy(desc(r.purchaseDate)).limit(200);
}

/** Receipts a charge could be, nearest first: for picking one by hand. */
export async function receiptChoices(userId: string, charge: Pick<ChargeView, "date" | "cents">) {
  const days = sql`abs(${r.purchaseDate} - ${charge.date}::date)`;
  return db
    .select({ id: r.id, store: r.merchantName, date: r.purchaseDate, cents: r.totalCents })
    .from(r)
    .where(
      and(
        visibleTo(userId),
        inArray(r.status, ["filed", "needs_review"]),
        isNotNull(r.totalCents),
        sql`${days} <= 45`,
        // Still has room: nothing matched yet, or only part of it.
        sql`coalesce((select sum(x.amount_cents) from charge_matches cm join bank_charges x on x.id = cm.charge_id where cm.receipt_id = ${r.id} and cm.state in ('auto', 'confirmed')), 0) < greatest(${r.totalCents}, 1)`,
      ),
    )
    .orderBy(sql`(${r.totalCents} = ${charge.cents}) desc`, days, desc(r.createdAt))
    .limit(60);
}

// ─── Matching ────────────────────────────────────────────────────────────────

const HISTORY = "18 months";

/** One at a time: the app and the worker both match charges, and taking charges away in the middle of that would leave each waiting for the other. */
export const whileNotMatching = <T>(work: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>): Promise<T> =>
  db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('bank-matching'))`);
    return work(tx);
  });

/** Goes over every charge without a receipt again. Quick, and safe to run at any time. */
export async function runMatching(): Promise<void> {
  await whileNotMatching(async (tx) => {
    // Matches made here, not by a person, are dropped once they stop fitting.
    await tx.execute(sql`delete from charge_matches cm using bank_charges x, bank_accounts ac, receipts rc
      where cm.charge_id = x.id and ac.id = x.account_id and rc.id = cm.receipt_id and (cm.state = 'suggested' or (cm.state = 'auto' and (
        rc.deleted_at is not null or rc.total_cents is distinct from x.amount_cents or x.ignored
        or (ac.visibility = 'private' and rc.visibility = 'private' and ac.added_by_id is distinct from rc.owner_id and ac.added_by_id is distinct from rc.uploaded_by_id
          and ac.added_by_id is distinct from rc.paid_by_id and not exists (select 1 from receipt_shares s where s.receipt_id = rc.id and (s.user_id = ac.added_by_id or 'u:' || ac.added_by_id = any(s.covered_by)))))))`);

    // What people confirmed teaches the store behind a bank's wording. Private things stay out of it.
    await tx.execute(sql`insert into bank_wordings (key, merchant_id)
      select distinct on (x.key) x.key, rc.merchant_id from charge_matches cm join bank_charges x on x.id = cm.charge_id join bank_accounts ac on ac.id = x.account_id join receipts rc on rc.id = cm.receipt_id
      where cm.state = 'confirmed' and rc.merchant_id is not null and rc.deleted_at is null and rc.visibility = 'household' and ac.visibility = 'household'
      order by x.key, cm.created_at desc
      on conflict (key) do update set merchant_id = excluded.merchant_id where bank_wordings.merchant_id <> excluded.merchant_id`);

    const open = await tx
      .select({ charge: c, account: a, merchantId: schema.bankWordings.merchantId })
      .from(c)
      .innerJoin(a, eq(a.id, c.accountId))
      .leftJoin(schema.bankWordings, eq(schema.bankWordings.key, c.key))
      .where(
        and(
          inArray(c.kind, ["purchase", "refund"]),
          eq(c.ignored, false),
          eq(a.onlyRefunds, false),
          sql`${c.date} > current_date - ${HISTORY}::interval`,
          sql`not exists (select 1 from charge_matches cm join receipts rc on rc.id = cm.receipt_id where cm.charge_id = ${c.id} and cm.state in ('auto', 'confirmed') and rc.deleted_at is null)`,
        ),
      )
      .orderBy(c.date, c.id);
    if (open.length === 0) return;

    // Spelled out: in a one-table select, Drizzle writes a column as plain "id", which these subqueries would take for their own.
    const receiptId = sql.raw(`"receipts"."id"`);
    const taken = sql<number>`coalesce((select sum(x.amount_cents) from charge_matches cm join bank_charges x on x.id = cm.charge_id where cm.receipt_id = ${receiptId} and cm.state in ('auto', 'confirmed')), 0)::int`;
    const whole = sql<boolean>`exists (select 1 from charge_matches cm where cm.receipt_id = ${receiptId} and cm.state in ('auto', 'confirmed') and not cm.part)`;
    const rows = await tx
      .select({ receipt: { id: r.id, date: r.purchaseDate, cents: r.totalCents, merchantId: r.merchantId, merchantName: r.merchantName, last4: r.cardLast4, paymentMethod: r.paymentMethod, tipCents: r.tipCents }, taken, who: { visibility: r.visibility, ownerId: r.ownerId, uploadedById: r.uploadedById, paidById: r.paidById, deletedAt: r.deletedAt, sharedWith } })
      .from(r)
      .where(
        and(
          isNull(r.deletedAt),
          inArray(r.status, ["filed", "needs_review"]),
          eq(r.currency, "USD"),
          isNotNull(r.totalCents),
          sql`${r.totalCents} <> 0`,
          sql`${r.purchaseDate} between ${open[0]!.charge.date}::date - 15 and ${open.at(-1)!.charge.date}::date + 2`,
          sql`not ${whole}`,
        ),
      )
      .orderBy(r.purchaseDate, r.createdAt);
    const receipts = rows.flatMap((x) => {
      const left = x.receipt.cents! - x.taken;
      return left === 0 ? [] : [{ ...x, match: { ...x.receipt, date: x.receipt.date!, cents: left, started: x.taken !== 0 } satisfies MatchReceipt, split: x.taken !== 0 }];
    });

    const refused = new Set((await tx.select({ chargeId: m.chargeId, receiptId: m.receiptId }).from(m).where(eq(m.state, "refused"))).map((x) => pairKey(x.chargeId, x.receiptId)));
    const cards = new Set((await tx.select({ last4s: a.last4s }).from(a)).flatMap((x) => x.last4s));

    // Shared cards go first, then each private account with what its owner can see.
    const groups = new Map<string, typeof open>();
    for (const x of open) {
      const g = x.account.visibility === "private" ? (x.account.addedById ?? "nobody") : "";
      groups.set(g, [...(groups.get(g) ?? []), x]);
    }
    const used = new Set<string>();
    const found: Proposal[] = [];
    for (const [viewer, list] of [...groups].sort(([x], [y]) => x.localeCompare(y))) {
      const pool = receipts.filter((x) => !used.has(x.receipt.id) && (viewer === "" || canSee(x.who, viewer)));
      const proposals = matchCharges(
        list.map(({ charge: x, account, merchantId }): MatchCharge => {
          const own = /^[^|]*\|[^|]*\|(\d{4})\|/.exec(x.fingerprint)?.[1];
          return { id: x.id, accountId: x.accountId, date: x.date, bought: x.bought, cents: x.amountCents, description: x.description, last4s: own ? [...account.last4s, own] : account.last4s, merchantId };
        }),
        pool.map((x) => x.match),
        { refused, cards },
      );
      const split = new Set(pool.filter((x) => x.split).map((x) => x.receipt.id));
      for (const p of proposals) {
        used.add(p.receiptId);
        // Finishing off a receipt that already has part of its charges is worth a look.
        found.push(split.has(p.receiptId) ? { ...p, part: true, state: "suggested" } : p);
      }
    }
    for (let i = 0; i < found.length; i += 500) await tx.insert(m).values(found.slice(i, i + 500)).onConflictDoNothing();
  });
}

/** After a receipt or a charge changed: look again, without failing whatever changed it. A refund may be for something that was sent back. */
export async function rematch(): Promise<void> {
  try {
    await runMatching();
  } catch (err) {
    console.error("bank matching failed", err);
  }
  await lookForRefunds();
}

/** Ties a charge to a receipt because a person said so, replacing what was there. */
export async function linkCharge(chargeId: string, receiptId: string, byId: string, opts: { part?: boolean; tipCents?: number | null } = {}): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(m).where(and(eq(m.chargeId, chargeId), inArray(m.state, ["auto", "suggested", "confirmed"])));
    const values = { state: "confirmed", part: opts.part ?? false, tipCents: opts.tipCents ?? null, byId };
    await tx
      .insert(m)
      .values({ chargeId, receiptId, ...values })
      .onConflictDoUpdate({ target: [m.chargeId, m.receiptId], set: values });
  });
}
