import "server-only";
import { randomUUID } from "node:crypto";
import { aliasedTable, and, asc, desc, eq, gt, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { SendBack, SendBackFile } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { enqueue } from "@/lib/jobs";
import { checkFiles, type IncomingFile, type StoredFile, storeFiles } from "@/lib/receipts/ingest";
import { receiptDir, removeDir } from "@/lib/storage";
import { aboutWhich, asks, type Asks, fromStore, type Known, type OnCard, type Outcome, type Paper, quietFrom, refundsFor, type SentItem, type Stage, stageOf, titleOf } from "./logic";
import { addedOn, boughtSince, cameBack, lockReturns, lookForRefunds, onCards, refundReceipts, type Seen, settle, since, theirsToSee, type Tx } from "./money";

/**
 * Things going back to a store: the slip that came with it, the day it was
 * handed over with the receipt for that, and the money coming back. The store
 * may say it never arrived, or forget the refund: then all of it is proof.
 *
 * They're no receipts. Nothing here counts as spending.
 */

const s = schema.sendBacks;
const f = schema.sendBackFiles;
const r = schema.receipts;

const today = (at = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: env.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

/** Everyone sees the household's; a private one exists only for whoever added it. */
export const seenBy = (userId: string): SQL => and(isNull(s.deletedAt), or(eq(s.visibility, "household"), eq(s.addedById, userId)))!;

const UUID = /^[0-9a-f-]{36}$/i;

// ─── Looking ─────────────────────────────────────────────────────────────────

export interface ReturnPhoto {
  id: string;
  pageNo: number;
  width: number | null;
  height: number | null;
}

export interface ReturnRow {
  id: string;
  title: string;
  store: string | null;
  takeTo: string | null;
  sendBy: string | null;
  droppedOn: string | null;
  expectedCents: number | null;
  refundedCents: number | null;
  outcome: Outcome | null;
  closedOn: string | null;
  stage: Stage;
  asks: Asks | null;
  isPrivate: boolean;
  thumbId: string | null;
  /** There's a photo of what they got at the counter. */
  hasProof: boolean;
  /** Money that came in and may be for this, while that's asked. */
  foundCents: number | null;
}

const firstPhoto = (kind: string) => sql<string | null>`(select x.id from send_back_files x where x.send_back_id = "send_backs"."id" and x.kind = ${kind} and x.thumb_key is not null order by x.created_at, x.page_no limit 1)`;

/** Every return this person can see: what still has to go, by its last day, then what's waited for the longest, then what's over. */
export async function listReturns(userId: string, only?: SQL): Promise<ReturnRow[]> {
  const rows = await db
    .select({ x: s, slip: firstPhoto("slip"), proof: firstPhoto("drop_off"), foundCents: sql<number | null>`(select -b.amount_cents from bank_charges b where b.id = "send_backs"."maybe_charge_id")` })
    .from(s)
    .where(and(seenBy(userId), only))
    .orderBy(sql`"send_backs"."outcome" is not null`, sql`"send_backs"."dropped_on" is not null`, sql`case when "send_backs"."outcome" is null then coalesce("send_backs"."dropped_on", "send_backs"."send_by") end asc nulls last`, desc(s.closedOn), desc(s.createdAt))
    .limit(300);
  const day = today();
  return rows.map(({ x, slip, proof, foundCents }) => ({
    id: x.id,
    title: titleOf(x),
    store: x.store,
    takeTo: x.takeTo,
    sendBy: x.sendBy,
    droppedOn: x.droppedOn,
    expectedCents: x.expectedCents,
    refundedCents: x.refundedCents,
    outcome: x.outcome as Outcome | null,
    closedOn: x.closedOn,
    stage: stageOf(x),
    asks: asks(x, day),
    isPrivate: x.visibility === "private",
    thumbId: slip ?? proof,
    hasProof: proof !== null,
    foundCents,
  }));
}

/** What isn't over yet, or has something to say. */
export const openReturns = (userId: string) => listReturns(userId, sql`("send_backs"."outcome" is null or ("send_backs"."again_charge_id" is not null and "send_backs"."again_settled_at" is null))`);

export interface MoneySeen {
  id: string;
  cents: number;
  date: string;
  /** The card it's on, or that it's a receipt. */
  on: string;
}

export interface ReturnView extends ReturnRow {
  items: SentItem[];
  returnNumber: string | null;
  orderNumber: string | null;
  trackingNumber: string | null;
  notes: string | null;
  mine: boolean;
  addedBy: string | null;
  addedOn: string;
  droppedBy: string | null;
  closedBy: string | null;
  contactedOn: string | null;
  quietUntil: string | null;
  slip: ReturnPhoto[];
  proof: ReturnPhoto[];
  /** The slip came as a PDF: to print it again. */
  pdfId: string | null;
  /** Where the refund was seen, when this person can see that card. */
  seenOn: string | null;
  /** Charged once more after it was given back. */
  again: MoneySeen | null;
  /** Money from that store this could be, when nothing was certain. */
  maybe: MoneySeen[];
  /** What they bought there lately, to say what should come back. */
  bought: MoneySeen[];
  /** For a drop-off receipt: the returns it could be for. */
  which: { id: string; title: string; sendBy: string | null; thumbId: string | null }[];
}

const LATELY = 120;
const before = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

export async function getReturn(userId: string, id: string): Promise<ReturnView | null> {
  if (!UUID.test(id)) return null;
  const [dropped, closed] = [aliasedTable(schema.user, "dropped"), aliasedTable(schema.user, "closed")];
  const [[row], [head], files] = await Promise.all([
    listReturns(userId, eq(s.id, id)),
    db
      .select({ x: s, addedOn, addedBy: schema.user.name, droppedBy: dropped.name, closedBy: closed.name })
      .from(s)
      .leftJoin(schema.user, eq(schema.user.id, s.addedById))
      .leftJoin(dropped, eq(dropped.id, s.droppedById))
      .leftJoin(closed, eq(closed.id, s.closedById))
      .where(and(eq(s.id, id), seenBy(userId))),
    db.select().from(f).where(eq(f.sendBackId, id)).orderBy(asc(f.createdAt), asc(f.pageNo)),
  ]);
  if (!row || !head) return null;
  const { x } = head;
  const a = schema.bankAccounts;
  const mine = theirsToSee(userId);
  // What a card that's only here for refunds has is shown with the return it's for, and then it's just somebody's card.
  const onIt = or(mine, eq(a.onlyRefunds, true))!;
  const named = (y: Seen): string | null => (y.ownerId === userId || (y.shared && !y.onlyRefunds) ? y.account : y.onlyRefunds && y.whose ? `${y.whose.split(" ")[0]}’s card` : null);
  const seen = (y: OnCard | Seen): MoneySeen => ({ id: y.id, cents: y.cents, date: y.date, on: "account" in y ? (named(y) ?? "someone’s card") : "a receipt" });
  const c = schema.bankCharges;

  const [refund, again, maybe, bought, which] = await Promise.all([
    x.refundChargeIds.length ? onCards(db, and(inArray(c.id, x.refundChargeIds), onIt)) : [],
    // Everyone who sees the return is asked about this, whoever's card it is.
    x.againChargeId && !x.againSettledAt ? onCards(db, eq(c.id, x.againChargeId)) : [],
    row.stage === "waiting" && !x.asksWhich ? moneyFor(userId, x, head.addedOn, onIt) : [],
    !x.outcome && x.store ? onCards(db, and(boughtSince(before(head.addedOn, LATELY)), mine)) : [],
    x.asksWhich ? listReturns(userId, and(isNull(s.outcome), isNull(s.droppedOn))) : [],
  ]);
  const photo = ({ id: fileId, pageNo, width, height }: SendBackFile): ReturnPhoto => ({ id: fileId, pageNo, width, height });
  const pages = (kind: string) => files.filter((y) => y.kind === kind && y.displayKey).map(photo);
  return {
    ...row,
    items: x.items,
    returnNumber: x.returnNumber,
    orderNumber: x.orderNumber,
    trackingNumber: x.trackingNumber,
    notes: x.notes,
    mine: x.addedById === userId,
    addedBy: head.addedBy,
    addedOn: head.addedOn,
    droppedBy: head.droppedBy,
    closedBy: head.closedBy,
    contactedOn: x.contactedOn,
    quietUntil: x.quietUntil,
    slip: pages("slip"),
    proof: pages("drop_off"),
    pdfId: files.find((y) => y.mime === "application/pdf")?.id ?? null,
    seenOn: refund[0] ? named(refund[0]) : null,
    again: again[0] ? seen(again[0]) : null,
    maybe: maybe.slice(0, 3).map(seen),
    bought: bought
      .filter((y) => fromStore(y, x.store!))
      .reverse()
      .slice(0, 8)
      .map(seen),
    which: which.filter((y) => y.id !== id).map((y) => ({ id: y.id, title: y.title, sendBy: y.sendBy, thumbId: y.thumbId })),
  };
}

/** Refunds from the same store that nothing else has claimed, the latest first. Only on cards this person can see. */
async function moneyFor(userId: string, x: SendBack, added: string, mine: SQL): Promise<(OnCard | Seen)[]> {
  const waiting = { id: x.id, store: x.store, expectedCents: x.expectedCents, droppedOn: x.droppedOn, addedOn: added, addedById: userId, not: x.notRefundIds };
  const from = since([waiting]);
  const [cards, papers] = await Promise.all([onCards(db, and(cameBack(from), mine)), refundReceipts(db, from)]);
  // The one that's asked about comes first.
  return refundsFor(waiting, [...cards, ...papers]).sort((y, z) => Number(z.id === x.maybeChargeId) - Number(y.id === x.maybeChargeId) || z.date.localeCompare(y.date));
}

/** The return that began as this receipt, or has its photo: links to it lead there. */
export async function returnOfReceipt(userId: string, receiptId: string): Promise<string | null> {
  if (!UUID.test(receiptId)) return null;
  const [x] = await db
    .select({ id: s.id })
    .from(s)
    .where(and(seenBy(userId), or(eq(s.id, receiptId), sql`exists (select 1 from send_back_files x where x.send_back_id = "send_backs"."id" and x.receipt_id = ${receiptId})`)))
    .orderBy(sql`"send_backs"."id" = ${receiptId} desc`, asc(s.createdAt))
    .limit(1);
  return x?.id ?? null;
}

/** For the Add page: photos that turned out to be about a return, by the receipt they were added as. */
export async function returnsAddedAs(userId: string, where: { receiptIds: string[] } | { since: SQL }) {
  if ("receiptIds" in where && where.receiptIds.length === 0) return [];
  const rows = await db
    .select({ receiptId: f.receiptId, kind: f.kind, thumbId: f.id, at: f.createdAt, x: s })
    .from(f)
    .innerJoin(s, eq(s.id, f.sendBackId))
    .where(and(seenBy(userId), "receiptIds" in where ? inArray(f.receiptId, where.receiptIds) : and(eq(f.addedById, userId), sql`${f.receiptId} is not null`, sql`${f.createdAt} >= ${where.since}`)))
    .orderBy(asc(f.pageNo), asc(s.createdAt));
  const out = new Map<string, { id: string; at: Date; returnId: string; title: string; sendBy: string | null; droppedOn: string | null; asksWhich: boolean; thumbId: string }>();
  for (const y of rows) {
    // The first page with a picture stands for it.
    const had = out.get(y.receiptId!);
    if (!had) out.set(y.receiptId!, { id: y.receiptId!, at: y.at, returnId: y.x.id, title: titleOf(y.x), sendBy: y.x.sendBy, droppedOn: y.x.droppedOn, asksWhich: y.x.asksWhich, thumbId: y.thumbId });
  }
  return [...out.values()];
}

// ─── Filing what was photographed ────────────────────────────────────────────

const copied = ({ pageNo, originalKey, displayKey, thumbKey, mime, bytes, width, height, sha256 }: StoredFile) => ({ pageNo, originalKey, displayKey, thumbKey, mime, bytes, width, height, sha256 });

/** What this person's photo could be about. A private photo only ever goes with returns of theirs that are private too. */
async function knownTo(tx: Tx, userId: string | null, visibility: string): Promise<Known[]> {
  const theirs = and(eq(s.visibility, "private"), eq(s.addedById, userId ?? ""));
  const rows = await tx
    .select({ x: s, hasSlip: sql<boolean>`exists (select 1 from send_back_files x where x.send_back_id = "send_backs"."id" and x.kind = 'slip')` })
    .from(s)
    .where(and(isNull(s.deletedAt), visibility === "private" ? theirs : or(eq(s.visibility, "household"), theirs), gt(s.createdAt, sql`now() - interval '400 days'`)))
    .orderBy(asc(s.createdAt));
  return rows.map(({ x, hasSlip }) => ({ ...x, over: x.outcome !== null, hasSlip }));
}

export interface FiledPaper {
  /** The returns it's with now. */
  ids: string[];
  isNew: boolean;
  asksWhich: boolean;
}

/**
 * Files a photo that turned out to be about a return: with the one it belongs
 * to, or as a new one. The receipt it was added as makes way. Null: that's
 * gone already.
 */
export async function filePaper(receiptId: string, paper: Paper, byId?: string): Promise<FiledPaper | null> {
  const filed = await db.transaction(async (tx) => {
    await lockReturns(tx);
    const receipt = await tx.query.receipts.findFirst({ where: and(eq(r.id, receiptId), isNull(r.deletedAt)) });
    if (!receipt) return null;
    const files = await tx.select().from(schema.receiptFiles).where(eq(schema.receiptFiles.receiptId, receiptId)).orderBy(asc(schema.receiptFiles.pageNo));
    const addedById = receipt.uploadedById;
    const { sure, maybe } = aboutWhich(paper, await knownTo(tx, addedById, receipt.visibility));
    if (sure.length === 0) {
      await tx.insert(s).values({
        id: receiptId,
        store: paper.store,
        items: paper.items,
        returnNumber: paper.returnNumber,
        orderNumber: paper.orderNumber,
        trackingNumber: paper.trackingNumber,
        takeTo: paper.place,
        sendBy: paper.sendBy,
        expectedCents: paper.cents,
        notes: receipt.notes,
        addedById,
        visibility: receipt.visibility,
        droppedOn: paper.droppedOn,
        droppedById: paper.droppedOn ? addedById : null,
        asksWhich: maybe.length > 0,
        createdAt: receipt.createdAt,
      });
    }
    for (const x of sure.length ? await tx.select().from(s).where(inArray(s.id, sure)) : []) await fillIn(tx, x, paper, addedById);
    const ids = sure.length ? sure : [receiptId];
    if (files.length) await tx.insert(f).values(ids.flatMap((id) => files.map((x) => ({ ...copied(x), sendBackId: id, kind: paper.kind, receiptId, addedById }))));
    await tx.delete(r).where(eq(r.id, receiptId));
    return { ids, isNew: sure.length === 0, asksWhich: maybe.length > 0, addedById };
  });
  if (!filed) return null;
  await lookForRefunds();
  // Whoever did this by hand is looking at it.
  if (filed.addedById && filed.addedById !== byId) await enqueue("notify", { kind: filed.asksWhich ? "send_back_which" : "send_back_added", sendBackId: filed.ids[0]!, userId: filed.addedById });
  return filed;
}

/** What a paper adds to a return we have: only what wasn't known. */
async function fillIn(tx: Tx, x: SendBack, paper: Paper, byId: string | null): Promise<void> {
  const went = !x.droppedOn && paper.droppedOn ? { droppedOn: paper.droppedOn, droppedById: byId } : {};
  await tx
    .update(s)
    .set({
      store: x.store ?? paper.store,
      items: x.items.length ? x.items : paper.items,
      returnNumber: x.returnNumber ?? paper.returnNumber,
      orderNumber: x.orderNumber ?? paper.orderNumber,
      trackingNumber: x.trackingNumber ?? paper.trackingNumber,
      takeTo: x.takeTo ?? paper.place,
      sendBy: x.sendBy ?? paper.sendBy,
      expectedCents: x.expectedCents ?? paper.cents,
      ...(paper.kind === "slip" ? { asksWhich: false } : {}),
      ...went,
      updatedAt: new Date(),
    })
    .where(eq(s.id, x.id));
}

// ─── Changing ────────────────────────────────────────────────────────────────

/** A return as this person may change it, locked until that's done. */
async function change<T>(userId: string, id: string, work: (tx: Tx, x: SendBack) => Promise<T>): Promise<T | null> {
  return db.transaction(async (tx) => {
    await lockReturns(tx);
    const [x] = UUID.test(id) ? await tx.select().from(s).where(and(eq(s.id, id), seenBy(userId))) : [];
    return x ? work(tx, x) : null;
  });
}
const update = (tx: Tx, id: string, set: Partial<typeof s.$inferInsert>) => tx.update(s).set({ ...set, updatedAt: new Date() }).where(eq(s.id, id));

export interface ReturnFields {
  store: string | null;
  items: SentItem[];
  sendBy: string | null;
  takeTo: string | null;
  returnNumber: string | null;
  orderNumber: string | null;
  trackingNumber: string | null;
  notes: string | null;
}

/** Typed in, without a slip. */
export async function addReturn(userId: string, x: Pick<ReturnFields, "store" | "items" | "sendBy"> & { expectedCents: number | null; isPrivate: boolean }): Promise<string> {
  const { isPrivate, ...fields } = x;
  const [made] = await db
    .insert(s)
    .values({ ...fields, addedById: userId, visibility: isPrivate ? "private" : "household" })
    .returning({ id: s.id });
  return made!.id;
}

export const saveReturn = (userId: string, id: string, fields: ReturnFields) =>
  change(userId, id, async (tx, x) => {
    // A later last day can be reminded of again.
    await update(tx, id, { ...fields, ...(fields.sendBy !== x.sendBy ? { remindersSent: x.remindersSent.filter((y) => !y.startsWith("send:")) } : {}) });
    return true;
  });

/** What should come back: an amount, perhaps the whole of a charge. */
export const expect = (userId: string, id: string, cents: number | null, chargeId: string | null) =>
  change(userId, id, async (tx) => {
    await update(tx, id, { expectedCents: cents, chargeId });
    return true;
  });

/** It was handed over. `photos` prove it, and can be for several at once. */
export async function dropOff(userId: string, ids: string[], on: string, photos: IncomingFile[] = []): Promise<string[] | null> {
  const typed = photos.length ? checkFiles(photos) : null;
  const dir = receiptDir(randomUUID());
  try {
    const stored = typed ? (await storeFiles(dir, typed)).files : [];
    const done = await db.transaction(async (tx) => {
      await lockReturns(tx);
      const open = await tx.select().from(s).where(and(inArray(s.id, ids), seenBy(userId)));
      if (open.length === 0) return null;
      for (const x of open) await update(tx, x.id, { droppedOn: on, droppedById: x.droppedOn ? x.droppedById : userId, quietUntil: null, asksWhich: false });
      if (stored.length) await tx.insert(f).values(open.flatMap((x) => stored.map((y) => ({ ...copied(y), sendBackId: x.id, kind: "drop_off", addedById: userId }))));
      return open.map((x) => x.id);
    });
    if (!done) await removeDir(dir);
    return done;
  } catch (err) {
    await removeDir(dir).catch(() => {});
    throw err;
  }
}

/** One more photo: of the slip, or of what they got at the counter. */
export async function addPhotos(userId: string, id: string, kind: "slip" | "drop_off", photos: IncomingFile[]): Promise<boolean> {
  const typed = checkFiles(photos);
  const dir = receiptDir(randomUUID());
  try {
    const { files } = await storeFiles(dir, typed);
    const ok = await change(userId, id, async (tx) => {
      await tx.insert(f).values(files.map((y) => ({ ...copied(y), sendBackId: id, kind, addedById: userId })));
      await update(tx, id, {});
      return true;
    });
    if (!ok) await removeDir(dir);
    return ok === true;
  } catch (err) {
    await removeDir(dir).catch(() => {});
    throw err;
  }
}

/** Undo, right after: it still has to go. The photo that came with it goes too. */
export async function undoDropOff(userId: string, ids: string[]): Promise<void> {
  const gone = await db.transaction(async (tx) => {
    await lockReturns(tx);
    const mine = await tx.select({ id: s.id }).from(s).where(and(inArray(s.id, ids), seenBy(userId), eq(s.droppedById, userId), isNull(s.outcome)));
    if (mine.length === 0) return [];
    await tx.update(s).set({ droppedOn: null, droppedById: null, updatedAt: new Date() }).where(inArray(s.id, mine.map((x) => x.id)));
    return tx
      .delete(f)
      .where(and(inArray(f.sendBackId, mine.map((x) => x.id)), eq(f.kind, "drop_off"), eq(f.addedById, userId), isNull(f.receiptId), gt(f.createdAt, sql`now() - interval '10 minutes'`)))
      .returning({ key: f.originalKey });
  });
  await forget(gone.map((x) => x.key));
}

/** Takes photos off the disk that no return has any more. */
async function forget(keys: string[]): Promise<void> {
  for (const dir of new Set(keys.map((k) => k.slice(0, k.lastIndexOf("/"))))) {
    if ((await db.$count(f, sql`${f.originalKey} like ${`${dir}/%`}`)) === 0) await removeDir(dir).catch((err) => console.error(err));
  }
}

/** Which returns a drop-off receipt is for. Nobody's: it's one we didn't have. */
export const sayWhich = (userId: string, id: string, ids: string[]) =>
  change(userId, id, async (tx, x) => {
    const others = ids.length ? await tx.select().from(s).where(and(inArray(s.id, ids), seenBy(userId))) : [];
    if (others.length === 0) {
      await update(tx, id, { asksWhich: false });
      return id;
    }
    const files = await tx.select().from(f).where(eq(f.sendBackId, id));
    for (const o of others) await fillIn(tx, o, { kind: "drop_off", store: x.store, items: [], sendBy: null, place: x.takeTo, droppedOn: x.droppedOn, returnNumber: null, orderNumber: null, trackingNumber: x.trackingNumber, cents: null }, x.droppedById);
    if (files.length) await tx.insert(f).values(others.flatMap((o) => files.map((y) => ({ ...copied(y), sendBackId: o.id, kind: y.kind, receiptId: y.receiptId, addedById: y.addedById, createdAt: y.createdAt }))));
    await tx.delete(s).where(eq(s.id, id));
    return others[0]!.id;
  });

/** It's over. Refunded: how much came back, and when. */
export const closeReturn = (userId: string, id: string, outcome: Outcome, x: { cents: number | null; on: string }) =>
  change(userId, id, async (tx) => {
    if (outcome === "refunded") await settle(tx, id, { ...x, chargeIds: [], receiptId: null, byId: userId });
    else await update(tx, id, { outcome, closedOn: x.on, closedById: userId, refundedCents: null, maybeChargeId: null, quietUntil: null });
    return true;
  });

/** This money is for it: a refund on a card, or a refund receipt. */
export const takeRefund = async (userId: string, id: string, moneyId: string): Promise<boolean> => {
  const mine = or(theirsToSee(userId), eq(schema.bankAccounts.onlyRefunds, true))!;
  const ok = await change(userId, id, async (tx, x) => {
    const [on] = await tx.select({ day: addedOn }).from(s).where(eq(s.id, id));
    const from = since([{ droppedOn: x.droppedOn, addedOn: on!.day }]);
    const card = (await onCards(tx, and(cameBack(from), mine))).find((y) => y.id === moneyId);
    const paper = card ? null : (await refundReceipts(tx, from)).find((y) => y.id === moneyId);
    const money = card ?? paper;
    if (!money) return false;
    await settle(tx, id, { cents: money.cents, on: money.date, chargeIds: card ? [card.id] : [], receiptId: paper ? paper.id : null, byId: userId });
    return true;
  });
  if (ok) await lookForRefunds();
  return ok === true;
};

/** None of this money is for it. Another return may be what it's for. */
export const notThis = async (userId: string, id: string, moneyIds: string[]): Promise<boolean> => {
  const ok = await change(userId, id, async (tx, x) => {
    await update(tx, id, { maybeChargeId: null, notRefundIds: [...new Set([...x.notRefundIds, ...moneyIds])] });
    return true;
  });
  if (ok) await lookForRefunds();
  return ok === true;
};

/** It isn't over after all. What was taken for its refund isn't taken again. */
export const reopenReturn = (userId: string, id: string) =>
  change(userId, id, async (tx, x) => {
    const wrong = [...x.refundChargeIds, ...(x.refundReceiptId ? [x.refundReceiptId] : [])];
    await update(tx, id, { outcome: null, closedOn: null, closedById: null, refundedCents: null, refundChargeIds: [], refundReceiptId: null, againChargeId: null, againSettledAt: null, notRefundIds: [...new Set([...x.notRefundIds, ...wrong])] });
    return true;
  });

/** Not yet. `contacted`: they've asked the store. */
export const notYet = (userId: string, id: string, contacted: boolean) =>
  change(userId, id, async (tx, x) => {
    if (!x.droppedOn) return false;
    const day = today();
    await update(tx, id, { quietUntil: contacted ? before(day, -7) : quietFrom(x.droppedOn, day), ...(contacted ? { contactedOn: day } : {}) });
    return true;
  });

/** What was charged again is for something else. */
export const settleAgain = (userId: string, id: string) =>
  change(userId, id, async (tx) => {
    await update(tx, id, { againSettledAt: new Date() });
    return true;
  });

/** Only whoever added it can keep it to themselves. */
export const setReturnPrivate = (userId: string, id: string, isPrivate: boolean) =>
  change(userId, id, async (tx, x) => {
    if (x.addedById !== userId) return false;
    await update(tx, id, { visibility: isPrivate ? "private" : "household" });
    return true;
  });

export const deleteReturn = (userId: string, id: string) =>
  change(userId, id, async (tx) => {
    await update(tx, id, { deletedAt: new Date() });
    return true;
  });

export async function restoreReturn(userId: string, id: string): Promise<void> {
  await db
    .update(s)
    .set({ deletedAt: null, updatedAt: new Date() })
    .where(and(eq(s.id, id), or(eq(s.visibility, "household"), eq(s.addedById, userId)), gt(s.deletedAt, sql`now() - interval '1 hour'`)));
}

/** It's a receipt after all: back to being one, and read as one. */
export async function makeReceipt(userId: string, id: string): Promise<string | null> {
  const rf = schema.receiptFiles;
  const receiptId = await change(userId, id, async (tx, x) => {
    const files = await tx.select().from(f).where(eq(f.sendBackId, id)).orderBy(asc(f.pageNo));
    if (files.length === 0) return null;
    await tx.insert(r).values({ id, status: "processing", source: "upload", uploadedById: x.addedById, ownerId: x.addedById, visibility: x.visibility, notes: x.notes, sha256: files[0]!.sha256, createdAt: x.createdAt });
    await tx.insert(rf).values(files.map((y) => ({ ...copied(y), receiptId: id, kind: y.displayKey ? "page" : "pdf" })));
    await tx.insert(schema.receiptEvents).values({ receiptId: id, userId, type: "created", data: { pages: files.filter((y) => y.displayKey).length } });
    await tx.delete(s).where(eq(s.id, id));
    // One still waiting its turn doesn't know it's a receipt.
    await tx.delete(schema.jobs).where(and(eq(schema.jobs.type, "extract"), eq(schema.jobs.status, "pending"), sql`${schema.jobs.payload}->>'receiptId' = ${id}`));
    return id;
  });
  if (receiptId) await enqueue("extract", { receiptId, asReceipt: true }, { dedupeKey: `extract:${receiptId}`, maxAttempts: 4 });
  return receiptId;
}
