import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, type SQL, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { cardHolder } from "@/lib/bank";
import { db, schema } from "@/lib/db";
import { groupBy } from "@/lib/group-by";
import { canSee, sharedWith, visibleTo } from "@/lib/receipts/access";
import { addDays, validDate } from "@/lib/receipts/derive";
import { type LoadedSplit, loadSplits, type NewSplit, payerOf, saveSplit, splitInput, startOver } from "@/lib/split";
import { type Share, shareOut, splitProportionally, type SplitMode, userWho } from "@/lib/split/shares";
import { findPurchase, linesOf, type Purchase, type Return, WINDOW_DAYS } from "./match";

/**
 * Returns: a receipt that gives money back is tied to the purchase it came
 * from, so its reminders stop and the money goes back to whoever it was for.
 * The purchase may be missing, or turn up later: a return stands on its own
 * until then.
 */

const r = schema.receipts;
const li = schema.lineItems;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Q = Tx | typeof db;

/** What a return waits on in Review while it's unclear which purchase it's from. */
export const ASKS = "which_purchase";
const READ = ["filed", "needs_review"];

/** For selects on receipts: money came back, for all of it or for part of an exchange. */
export const givesBack = sql<boolean>`("receipts"."total_cents" < 0 or exists (select 1 from line_items b where b.receipt_id = "receipts"."id" and b.returned))`;

/** For selects on warranties: what it covers went back to the store. */
export const wentBack = sql<boolean>`coalesce(case when "warranties"."line_item_id" is not null then
    (select sum(b.quantity) from line_items b join receipts x on x.id = b.receipt_id where b.return_of_line_id = "warranties"."line_item_id" and x.deleted_at is null) >= (select l.quantity from line_items l where l.id = "warranties"."line_item_id")
  else (select -sum(x.total_cents) from receipts x where x.return_of_id = "warranties"."receipt_id" and x.deleted_at is null) >= (select p.total_cents from receipts p where p.id = "warranties"."receipt_id") end, false)`;

const cols = {
  id: r.id,
  status: r.status,
  visibility: r.visibility,
  ownerId: r.ownerId,
  uploadedById: r.uploadedById,
  paidById: r.paidById,
  splitMode: r.splitMode,
  splitAt: r.splitAt,
  merchantId: r.merchantId,
  merchantName: r.merchantName,
  date: r.purchaseDate,
  totalCents: r.totalCents,
  last4: r.cardLast4,
  categoryId: r.categoryId,
  taxType: r.taxType,
  reviewReasons: r.reviewReasons,
  reviewedAt: r.reviewedAt,
  returnOfId: r.returnOfId,
  returnSettledAt: r.returnSettledAt,
  createdAt: r.createdAt,
  deletedAt: r.deletedAt,
  originalDate: sql<string | null>`"receipts"."raw_extraction"->>'original_date'`,
  sharedWith,
};

async function load(q: Q, where: SQL | undefined, limit = 2000) {
  const rows = await q.select(cols).from(r).where(and(isNull(r.deletedAt), where)).orderBy(desc(r.purchaseDate), desc(r.createdAt)).limit(limit);
  if (rows.length === 0) return [];
  const lines = await q
    .select({
      id: li.id,
      receiptId: li.receiptId,
      description: li.description,
      name: li.normalizedName,
      cents: li.totalCents,
      quantity: li.quantity,
      categoryId: li.categoryId,
      taxType: li.taxType,
      returned: li.returned,
      returnOfLineId: li.returnOfLineId,
      gone: sql<number>`coalesce((select sum(b.quantity) from line_items b join receipts x on x.id = b.receipt_id where b.return_of_line_id = "line_items"."id" and x.deleted_at is null), 0)::real`,
    })
    .from(li)
    .where(inArray(li.receiptId, rows.map((x) => x.id)))
    .orderBy(asc(li.position));
  const by = groupBy(lines, (l) => l.receiptId);
  return rows.map((x) => ({ ...x, lines: by.get(x.id) ?? [] }));
}
type Loaded = Awaited<ReturnType<typeof load>>[number];

/** The lines that gave money back. On a plain refund that's every negative one, whatever Claude called it. */
const givenBack = (x: Loaded) => x.lines.filter((l) => l.cents < 0 && (l.returned || (x.totalCents ?? 0) < 0));

function asReturn(x: Loaded): Return {
  const lines = givenBack(x).map((l) => ({ id: l.id, description: l.description, name: l.name, cents: -l.cents, quantity: l.quantity }));
  const cents = (x.totalCents ?? 0) < 0 ? -x.totalCents! : lines.reduce((s, l) => s + l.cents, 0);
  return { date: x.date!, last4: x.last4, originalDate: validDate(x.originalDate), cents, lines };
}

/** `mine`: a return already tied to it, whose own items don't count as gone. */
function asPurchase(x: Loaded, mine?: Loaded): Purchase {
  const own = (id: string) => mine?.lines.reduce((s, l) => s + (l.returnOfLineId === id ? l.quantity : 0), 0) ?? 0;
  return { id: x.id, date: x.date!, last4: x.last4, cents: x.totalCents ?? 0, lines: x.lines.filter((l) => l.cents > 0).map((l) => ({ id: l.id, description: l.description, name: l.name, cents: l.cents, quantity: l.quantity, left: l.quantity - l.gone + own(l.id) })) };
}

const boughtSomething = sql`("receipts"."total_cents" > 0 or exists (select 1 from line_items b where b.receipt_id = "receipts"."id" and b.total_cents > 0))`;

/** What these returns could have come from: the same stores, up to a year before. */
async function purchasesFor(q: Q, returns: Loaded[]): Promise<Loaded[]> {
  const stores = [...new Set(returns.flatMap((x) => x.merchantId ?? []))];
  const dates = returns.map((x) => x.date!).sort();
  if (stores.length === 0) return [];
  return load(q, and(inArray(r.status, READ), inArray(r.merchantId, stores), gte(r.purchaseDate, addDays(dates[0]!, -WINDOW_DAYS)), lte(r.purchaseDate, dates.at(-1)!), boughtSomething));
}

/** Whoever added the return is who it's looked up for: nobody finds out about a purchase that's kept from them. */
const candidates = (x: Loaded, all: Loaded[]) =>
  all.filter((p) => p.id !== x.id && p.returnOfId !== x.id && p.merchantId === x.merchantId && canSee(p, x.uploadedById ?? x.ownerId ?? "") && (!x.returnSettledAt || p.createdAt > x.returnSettledAt));

const search = (x: Loaded, all: Loaded[]) => findPurchase(asReturn(x), candidates(x, all).map((p) => asPurchase(p)));

/** What's still unclear about a receipt, less these. Worked out by the database from what it says at that moment: somebody may be answering one of its questions right now. */
const without = (reasons: string[]): SQL => reasons.reduce<SQL>((left, y) => sql`array_remove(${left}, ${y})`, sql`${r.reviewReasons}`);

/** Goes over every return again. Quick, changes nothing that's already right, and safe to run at any time. */
export async function runReturns(): Promise<void> {
  await db.transaction(async (tx) => {
    // One at a time: the app and the worker both call this.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('returns'))`);
    const returns = await load(tx, and(inArray(r.status, READ), isNotNull(r.purchaseDate), sql`"receipts"."purchase_date" > current_date - 800`, givesBack));
    // Corrected since: it turned out to be an ordinary purchase.
    for (const x of await load(tx, and(isNotNull(r.returnOfId), sql`not ${givesBack}`))) await untie(tx, x);
    if (returns.length === 0) return;

    const tied = returns.filter((x) => x.returnOfId);
    const origins = new Map((tied.length ? await load(tx, inArray(r.id, tied.map((x) => x.returnOfId!))) : []).map((p) => [p.id, p]));
    const loose: Loaded[] = returns.filter((x) => !x.returnOfId);
    for (const x of tied) {
      const p = origins.get(x.returnOfId!);
      // Deleted since, or kept from the person who returned it.
      if (p && canSee(p, x.uploadedById ?? x.ownerId ?? "")) await follow(tx, x, p, linesOf(asReturn(x), asPurchase(p, x)));
      else {
        await untie(tx, x);
        loose.push({ ...x, returnOfId: null });
      }
    }

    const open = loose.filter((x) => x.merchantId);
    const pool = open.length ? await purchasesFor(tx, open) : [];
    for (const x of loose) {
      const { sure, maybe } = x.merchantId ? search(x, pool) : { sure: null, maybe: [] };
      if (sure) {
        const p = pool.find((y) => y.id === sure.purchaseId)!;
        await tie(tx, x, p, sure.lines, { byId: null, takeOver: x.reviewedAt === null });
        // The next return of the same thing can't have come from the same one.
        for (const l of p.lines) l.gone += x.lines.reduce((s, y) => s + (sure.lines.get(y.id) === l.id ? y.quantity : 0), 0);
      } else if (maybe.length > 0 !== x.reviewReasons.includes(ASKS)) {
        const reasons = maybe.length > 0 ? sql`array_append(${without([ASKS])}, ${ASKS})` : without([ASKS]);
        await tx.update(r).set({ reviewReasons: reasons, status: sql`case when cardinality(${reasons}) > 0 then 'needs_review' else 'filed' end` }).where(and(eq(r.id, x.id), inArray(r.status, READ)));
      }
    }
  });
}

/** Ties a return to its purchase. `takeOver`: it's filed the way the purchase was. */
async function tie(tx: Tx, x: Loaded, p: Loaded, lines: Map<string, string>, opts: { byId: string | null; takeOver: boolean }): Promise<void> {
  const from = new Map(p.lines.map((l) => [l.id, l]));
  const settled = [ASKS];
  const set: PgUpdateSetSource<typeof r> = { returnOfId: p.id, updatedAt: new Date() };
  if (opts.byId) set.returnSettledAt = new Date();
  // Something bought in private isn't announced by giving it back.
  if (p.visibility === "private") set.visibility = "private";
  if (opts.takeOver) {
    const weight = new Map<string, number>();
    for (const l of givenBack(x)) {
      const was = from.get(lines.get(l.id) ?? "");
      if (!was) continue;
      if (was.categoryId) weight.set(was.categoryId, (weight.get(was.categoryId) ?? 0) - l.cents);
      if (was.categoryId !== l.categoryId || was.taxType !== l.taxType) await tx.update(li).set({ categoryId: was.categoryId ?? l.categoryId, taxType: was.taxType }).where(eq(li.id, l.id));
    }
    // An exchange is mostly about what was taken home.
    if ((x.totalCents ?? 0) < 0) {
      const categoryId = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? p.categoryId ?? x.categoryId;
      set.categoryId = categoryId;
      set.taxType = p.taxType;
      if (categoryId) settled.push("unknown_category");
    }
  }
  if (x.reviewReasons.some((y) => settled.includes(y))) {
    set.reviewReasons = without(settled);
    set.status = sql`case when cardinality(${without(settled)}) = 0 and ${r.status} = 'needs_review' and ${r.totalCents} is not null then 'filed' else ${r.status} end`;
  }
  await tx.update(r).set(set).where(eq(r.id, x.id));
  await tx.insert(schema.receiptEvents).values({ receiptId: x.id, userId: opts.byId, type: "return_linked", data: { purchaseId: p.id } });
  await follow(tx, x, p, lines);
}

/** Keeps a tied return in step with its purchase: which lines came back, and, unless someone said otherwise, who it was for. */
async function follow(tx: Tx, x: Loaded, p: Loaded, lines: Map<string, string>): Promise<void> {
  for (const l of givenBack(x)) {
    const to = lines.get(l.id) ?? null;
    if (l.returnOfLineId !== to) await tx.update(li).set({ returnOfLineId: to }).where(eq(li.id, l.id));
  }
  if (x.splitAt !== null || x.totalCents === null) return;

  const splits = await loadSplits([x.id, p.id], tx);
  const now = splits.get(x.id);
  const holder = await cardHolder(x.last4, tx);
  // Nobody owed anything for the purchase, and the money went back to one of them: nobody does for this either.
  const open = p.splitMode !== null && !p.paidById && (!holder || splits.get(p.id)?.people.some((y) => y.who === userWho(holder)));
  const next = sharedLike(x, p, splits.get(p.id), lines, open ? null : (holder ?? payerOf(p).slice(2)));
  const simple = next.people.length === 1 && next.people[0]!.who.startsWith("u:") && !next.people[0]!.coveredBy;
  const set = (who: string[] | undefined) => [...(who ?? [])].sort().join();
  const same = simple
    ? !now && userWho(x.ownerId ?? "") === next.people[0]!.who && (x.paidById ?? x.ownerId) === next.paidById
    : now && (next.paidById === null ? x.paidById === null : payerOf(x).slice(2) === next.paidById) && x.splitMode === next.mode && JSON.stringify(now.people) === JSON.stringify(next.people) && next.lines.every((l) => set(now.lines.get(l.id)) === set(l.who));
  if (same) return;
  // Nobody said so on the return itself: it goes on following the purchase.
  await saveSplit(tx, x.id, next, { addedById: x.uploadedById, assumed: true });
}

/** Who gets the money: the same people as for the purchase, in the same proportions. */
function sharedLike(x: Loaded, p: Loaded, split: LoadedSplit | undefined, lines: Map<string, string>, paidById: string | null): NewSplit {
  const part = ({ who, coveredBy }: Pick<Share, "who" | "coveredBy">, cents: number | null = null): Share => ({ who, cents, ...(coveredBy ? { coveredBy } : {}) });
  const even = (people: Pick<Share, "who" | "coveredBy">[]): NewSplit => ({ paidById, mode: "even", people: people.map((y) => part(y)), lines: [] });
  if (!split) return even([{ who: userWho(p.ownerId ?? paidById ?? "") }]);
  if (split.people.length === 1 || p.splitMode === "even" || p.totalCents === null) return even(split.people);
  if (p.splitMode === "item") {
    const who = givenBack(x).map((l) => ({ id: l.id, who: split.lines.get(lines.get(l.id) ?? "") ?? [] }));
    const people = split.people.filter((y) => who.some((l) => l.who.includes(y.who)));
    if (people.length === 0) return even(split.people);
    return people.length === 1 ? even(people) : { paidById, mode: "item", people: people.map((y) => part(y)), lines: who };
  }
  const parts = shareOut(splitInput({ ...p, totalCents: p.totalCents }, split, p.lines.map((l) => ({ id: l.id, totalCents: l.cents })))).parts;
  const cents = splitProportionally(x.totalCents!, split.people.map(({ who }) => Math.abs(parts.get(who) ?? 0)));
  return { paidById, mode: "amount" satisfies SplitMode, people: split.people.map((y, i) => part(y, cents[i])), lines: [] };
}

/** Takes a return off its purchase. Who it's for goes back to how it started, unless someone said. */
async function untie(tx: Tx, x: Loaded): Promise<void> {
  await tx.update(li).set({ returnOfLineId: null }).where(eq(li.receiptId, x.id));
  await tx.update(r).set({ returnOfId: null, updatedAt: new Date() }).where(eq(r.id, x.id));
  if (x.splitAt === null) await startOver(tx, { ...x, cardLast4: x.last4 }, x.visibility === "private");
}

/** Someone said which purchase it's from, or, with null, that it isn't here. False: that can't be. */
export async function setPurchase(tx: Tx, userId: string, returnId: string, purchaseId: string | null, opts: { takeOver: boolean }): Promise<boolean> {
  const [x] = await load(tx, and(eq(r.id, returnId), givesBack));
  if (!x || !x.date) return false;
  if (purchaseId === null) {
    if (x.returnOfId) {
      await untie(tx, x);
      await tx.insert(schema.receiptEvents).values({ receiptId: x.id, userId, type: "return_unlinked" });
    }
    await tx.update(r).set({ returnSettledAt: new Date() }).where(eq(r.id, x.id));
    return true;
  }
  const [p] = await load(tx, and(eq(r.id, purchaseId), ne(r.id, returnId), visibleTo(userId), boughtSomething));
  if (!p || !p.date) return false;
  if (x.returnOfId && x.returnOfId !== p.id) await untie(tx, x);
  await tie(tx, x, p, linesOf(asReturn(x), asPurchase(p)), { byId: userId, takeOver: opts.takeOver });
  return true;
}

/** The photos of these receipts, in page order. */
async function pagesOf(receiptIds: string[]): Promise<Map<string, PurchaseOffer["pages"]>> {
  const f = schema.receiptFiles;
  const rows = receiptIds.length ? await db.select({ id: f.id, receiptId: f.receiptId, pageNo: f.pageNo, width: f.width, height: f.height }).from(f).where(and(inArray(f.receiptId, receiptIds), eq(f.kind, "page"))).orderBy(asc(f.pageNo)) : [];
  const out = new Map<string, PurchaseOffer["pages"]>();
  for (const { receiptId, ...page } of rows) out.set(receiptId, [...(out.get(receiptId) ?? []), page]);
  return out;
}

export interface PurchaseOffer {
  id: string;
  merchantName: string | null;
  date: string | null;
  totalCents: number | null;
  pages: { id: string; pageNo: number; width: number | null; height: number | null }[];
  /** What on it looks like the thing given back. */
  items: string[];
}

/** For each return that's waiting in Review: the purchases it could be from. */
export async function purchaseOffers(userId: string, returnIds: string[]): Promise<Map<string, PurchaseOffer[]>> {
  const out = new Map<string, PurchaseOffer[]>();
  if (returnIds.length === 0) return out;
  const returns = (await load(db, and(inArray(r.id, returnIds), isNotNull(r.purchaseDate)))).filter((x) => x.merchantId);
  const pool = returns.length ? await purchasesFor(db, returns) : [];
  const pages = await pagesOf(pool.map((p) => p.id));
  for (const x of returns) {
    const { sure, maybe } = search(x, pool);
    out.set(
      x.id,
      (sure ? [sure] : maybe).flatMap((fit) => {
        const p = pool.find((y) => y.id === fit.purchaseId)!;
        if (!canSee(p, userId)) return [];
        const ids = new Set(fit.lines.values());
        return [{ id: p.id, merchantName: p.merchantName, date: p.date, totalCents: p.totalCents, pages: pages.get(p.id) ?? [], items: p.lines.filter((l) => ids.has(l.id)).map((l) => l.name ?? l.description) }];
      }),
    );
  }
  return out;
}

/** Everything a return could be from, for picking by hand: the same store first, then the latest. */
export async function purchaseChoices(userId: string, returnId: string) {
  const [x] = await load(db, and(eq(r.id, returnId), visibleTo(userId)));
  if (!x) return [];
  const names = sql<string | null>`(select string_agg(coalesce(l.normalized_name, l.description), ' ' order by l.position) from line_items l where l.receipt_id = "receipts"."id")`;
  const rows = await db
    .select({ id: r.id, merchantName: r.merchantName, date: r.purchaseDate, totalCents: r.totalCents, items: names })
    .from(r)
    .where(and(visibleTo(userId), inArray(r.status, READ), ne(r.id, returnId), boughtSomething, x.date ? and(lte(r.purchaseDate, x.date), gte(r.purchaseDate, addDays(x.date, -WINDOW_DAYS))) : undefined))
    .orderBy(...(x.merchantId ? [sql`("receipts"."merchant_id" = ${x.merchantId}) desc nulls last`] : []), desc(r.purchaseDate))
    .limit(200);
  const pages = await pagesOf(rows.map((p) => p.id));
  return rows.map((p) => ({ ...p, pages: pages.get(p.id) ?? [] }));
}

/** For a receipt's page: the purchase it gives back, and what was given back of it. Only what this person can see. */
export async function returnsAround(userId: string, receiptId: string, returnOfId: string | null) {
  const pick = { id: r.id, merchantName: r.merchantName, date: r.purchaseDate, totalCents: r.totalCents };
  const [of, back] = await Promise.all([
    returnOfId ? db.select(pick).from(r).where(and(eq(r.id, returnOfId), visibleTo(userId))) : [],
    db.select({ ...pick, lines: sql<string[]>`array(select l.return_of_line_id::text from line_items l where l.receipt_id = "receipts"."id" and l.return_of_line_id is not null)` }).from(r).where(and(eq(r.returnOfId, receiptId), visibleTo(userId))).orderBy(asc(r.purchaseDate)),
  ]);
  return { of: of[0] ?? null, back };
}
