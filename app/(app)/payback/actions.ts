"use server";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { enqueue } from "@/lib/jobs";
import { PERSON_COLORS } from "@/lib/people";
import { canEdit, findReceipt } from "@/lib/receipts/access";
import { receiptsChanged } from "@/lib/receipts/changed";
import { validDate } from "@/lib/receipts/derive";
import { assertUser, AuthError } from "@/lib/session";
import { canCover, canPick, loadBalances, loadPeople, type PersonOption, saveSplit, theirFriend, toOption } from "@/lib/split";
import { choices, covers } from "@/lib/split/choices";
import { contactWho, isContact, MOST_PEOPLE, shortNames, SPLIT_MODES, userWho, type Who } from "@/lib/split/shares";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const uuid = z.string().uuid();
const who = z.string().regex(/^(u:[\w-]{1,100}|c:[0-9a-f-]{36})$/);
const party = z.string().regex(/^(u:[\w-]{1,100}|[cg]:[0-9a-f-]{36})$/);
const name = z.string().trim().min(1).max(60);

function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  if (err instanceof z.ZodError) return { ok: false, error: "Something in there isn't right. Check it and try again." };
  console.error(err);
  return { ok: false, error: "Couldn't save. Try again." };
}

// ─── Who a receipt is for ────────────────────────────────────────────────────

const Split = z.object({
  receiptId: uuid,
  paidById: z.string().min(1).max(100),
  mode: z.enum(SPLIT_MODES),
  people: z
    .array(z.object({ who, cents: z.number().int().nullable(), coveredBy: z.array(who).min(1).max(10).optional() }))
    .min(1)
    .max(MOST_PEOPLE),
  lines: z.array(z.object({ id: uuid, who: z.array(who).max(MOST_PEOPLE) })).max(300),
});
export type SplitDraft = z.infer<typeof Split>;

/** Who paid, and who it's for. */
export async function setSplit(raw: SplitDraft): Promise<Result> {
  try {
    const user = await assertUser("member");
    const v = Split.parse(raw);
    const receipt = await findReceipt(v.receiptId);
    if (!receipt || !canEdit(receipt, user)) throw new AuthError(403, "You can't edit this receipt.");
    if (receipt.totalCents === null) return { ok: false, error: "Add the total first." };

    const everyone = await loadPeople();
    const rs = schema.receiptShares;
    const already = new Set((await db.select({ id: rs.contactId, by: rs.coveredBy }).from(rs).where(eq(rs.receiptId, receipt.id))).flatMap((x) => [`c:${x.id}`, ...(x.by ?? [])]));
    if ([...already].some((w) => theirFriend(everyone.get(w), user.id))) throw new AuthError(403, "Only whoever split this receipt can change who it's for.");
    const payer = everyone.get(`u:${v.paidById}`);
    if (!payer || (!payer.active && receipt.paidById !== v.paidById)) return { ok: false, error: "Unknown person." };
    const picked = new Set(v.people.map((p) => p.who));
    if (picked.size !== v.people.length) return { ok: false, error: "Someone is in there twice." };
    for (const w of [...picked, ...v.people.flatMap((p) => p.coveredBy ?? [])]) {
      const p = everyone.get(w);
      if (!p || !(canPick(p, user.id) || already.has(w) || w === `u:${receipt.ownerId}`)) return { ok: false, error: "Unknown person." };
    }
    if (!canCover(everyone, v.people)) return { ok: false, error: "Only people in the household can cover for each other." };
    if (picked.size > 1 && v.mode === "amount" && v.people.reduce((s, p) => s + (p.cents ?? 0), 0) !== receipt.totalCents) return { ok: false, error: "The amounts don't add up to the total." };
    if (v.mode === "item") {
      const li = schema.lineItems;
      const own = new Set((await db.select({ id: li.id }).from(li).where(eq(li.receiptId, receipt.id))).map((x) => x.id));
      if (v.lines.some((l) => !own.has(l.id) || l.who.some((w) => !picked.has(w)) || new Set(l.who).size !== l.who.length)) return { ok: false, error: "The items changed. Close this and open it again." };
    }

    await db.transaction(async (tx) => {
      await saveSplit(tx, receipt.id, v);
      await tx.insert(schema.receiptEvents).values({ receiptId: receipt.id, userId: user.id, type: "split" });
    });
    await receiptsChanged();
    if (receipt.purchaseDate) {
      const month = receipt.purchaseDate.slice(0, 7);
      await enqueue("budget-check", { month }, { dedupeKey: `budget-check:${month}`, runAt: new Date(Date.now() + 60_000) });
    }
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ─── Settling up ─────────────────────────────────────────────────────────────

const Payment = z.object({
  other: party,
  /** in: they paid me. out: I paid them. */
  direction: z.enum(["in", "out"]),
  cents: z.number().int().positive().max(100_000_000),
  date: z.string(),
  method: z.enum(["zelle", "cash", "other"]),
  chargeId: uuid.nullable(),
  /** Putting back one that was removed: when it was first written down, so it lands where it was. */
  madeAt: z.date().optional(),
});
export type PaymentInput = z.input<typeof Payment>;

const column = (w: Who, side: "from" | "to") => (isContact(w) ? { [`${side}ContactId`]: w.slice(2) } : { [`${side}UserId`]: w.slice(2) });

/** Writes down that money changed hands. Either side can; nothing is sent anywhere. */
export async function recordPayment(raw: PaymentInput): Promise<Result<{ id: string }>> {
  try {
    const user = await assertUser("member");
    const v = Payment.parse(raw);
    const date = validDate(v.date);
    if (!date) return { ok: false, error: "Pick a date." };
    const { me, mine } = await loadBalances(user.id);
    const b = mine.find((x) => x.other.party === v.other);
    if (!b) return { ok: false, error: "There's nothing between you two to settle." };
    if (v.chargeId) {
      const [c, a] = [schema.bankCharges, schema.bankAccounts];
      const [own] = await db.select({ id: c.id }).from(c).innerJoin(a, eq(a.id, c.accountId)).where(and(eq(c.id, v.chargeId), eq(a.addedById, user.id)));
      if (!own) throw new AuthError(403, "That payment isn't on your account.");
    }
    // For people who share a balance any of them will do: this person, or the first.
    const mineWho = me.members.find((m) => m.who === `u:${user.id}`)!.who;
    const otherWho = b.other.members[0]!.who;
    const [from, to] = v.direction === "in" ? [otherWho, mineWho] : [mineWho, otherWho];
    const [made] = await db
      .insert(schema.settlements)
      .values({ ...column(from, "from"), ...column(to, "to"), cents: v.cents, date, method: v.method, chargeId: v.chargeId, createdById: user.id, createdAt: v.madeAt && v.madeAt < new Date() ? v.madeAt : new Date() })
      .onConflictDoNothing()
      .returning({ id: schema.settlements.id });
    if (!made) return { ok: false, error: "That one is recorded already." };
    refresh();
    return { ok: true, id: made.id };
  } catch (err) {
    return fail(err);
  }
}

/** Takes a payment back out. Returns what it was, so Undo can put it back. */
export async function removePayment(id: string): Promise<Result<{ was: PaymentInput }>> {
  try {
    const user = await assertUser("member");
    const ref = uuid.parse(id);
    const { me, mine } = await loadBalances(user.id);
    const s = schema.settlements;
    const [row] = await db.select().from(s).where(eq(s.id, ref));
    const b = mine.find((x) => [...x.open, ...x.settled].some((l) => l.kind === "payment" && l.ref === ref));
    if (!row || !b) throw new AuthError(403, "Only the two people it's between can remove it.");
    await db.delete(s).where(eq(s.id, ref));
    refresh();
    const paid = new Set(me.members.map((m) => m.who)).has(row.fromUserId ? `u:${row.fromUserId}` : `c:${row.fromContactId}`);
    return { ok: true, was: { other: b.other.party, direction: paid ? "out" : "in", cents: row.cents, date: row.date, method: row.method as PaymentInput["method"], chargeId: row.chargeId, madeAt: row.createdAt } };
  } catch (err) {
    return fail(err);
  }
}

/** "Not a repayment": stop asking about this money. */
export async function setNotRepayment(chargeId: string, value: boolean): Promise<Result> {
  try {
    const user = await assertUser("member");
    const [c, a] = [schema.bankCharges, schema.bankAccounts];
    const [own] = await db.select({ id: c.id }).from(c).innerJoin(a, eq(a.id, c.accountId)).where(and(eq(c.id, uuid.parse(chargeId)), eq(a.addedById, user.id)));
    if (!own) throw new AuthError(403, "That payment isn't on your account.");
    await db.update(c).set({ notRepayment: z.boolean().parse(value) }).where(eq(c.id, own.id));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ─── People without an account ───────────────────────────────────────────────

const Contact = z.object({ name, household: z.boolean() });

export async function addContact(raw: z.infer<typeof Contact>): Promise<Result<{ person: PersonOption }>> {
  try {
    const user = await assertUser("member");
    const v = Contact.parse(raw);
    const people = [...(await loadPeople()).values()];
    const same = people.find((p) => canPick(p, user.id) && p.name.toLowerCase() === v.name.toLowerCase());
    if (same) return { ok: false, error: `${same.name} is on the list already.` };
    // The colour worn by the fewest people so far.
    const color = [...PERSON_COLORS].sort((x, y) => people.filter((p) => p.color === x).length - people.filter((p) => p.color === y).length)[0]!;
    const [made] = await db.insert(schema.contacts).values({ ...v, color, addedById: user.id }).returning({ id: schema.contacts.id });
    refresh();
    return { ok: true, person: { who: contactWho(made!.id), name: v.name, short: shortNames([v.name, ...people.map((p) => p.name)])[0]!, color, household: v.household, groupId: null, group: null } };
  } catch (err) {
    return fail(err);
  }
}

/** Someone's friend is theirs alone to change; relatives are everyone's. */
async function contactFor(id: string, user: { id: string; role: string }) {
  const c = schema.contacts;
  const [x] = await db.select().from(c).where(eq(c.id, uuid.parse(id)));
  if (!x || !(x.household || x.addedById === user.id)) throw new AuthError(403, "You can't change this person.");
  return x;
}

export async function saveContact(id: string, raw: z.infer<typeof Contact>): Promise<Result> {
  try {
    const user = await assertUser("member");
    const v = Contact.parse(raw);
    const x = await contactFor(id, user);
    await db
      .update(schema.contacts)
      // Only people in the household can share a balance.
      .set({ ...v, ...(v.household ? {} : { settleGroupId: null }), addedById: x.addedById ?? user.id })
      .where(eq(schema.contacts.id, x.id));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Takes someone off the list. Receipts and payments that name them keep doing so. */
export async function archiveContact(id: string, archived: boolean): Promise<Result> {
  try {
    const user = await assertUser("member");
    const x = await contactFor(id, user);
    await db.update(schema.contacts).set({ archived: z.boolean().parse(archived) }).where(eq(schema.contacts.id, x.id));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** They joined with an account of their own: everything in the contact's name becomes the account's. */
export async function linkContact(id: string, userId: string): Promise<Result> {
  try {
    const user = await assertUser("member");
    const contact = await contactFor(id, user);
    const target = await db.query.user.findFirst({ where: and(eq(schema.user.id, z.string().max(100).parse(userId)), eq(schema.user.disabled, false)) });
    if (!target) return { ok: false, error: "Unknown person." };
    await db.transaction(async (tx) => {
      const [cid, uid] = [contact.id, target.id];
      // Named twice on one receipt: one share, with both amounts.
      await tx.execute(sql`update receipt_shares u set cents = coalesce(u.cents, 0) + c.cents from receipt_shares c where c.contact_id = ${cid} and c.cents is not null and u.receipt_id = c.receipt_id and u.user_id = ${uid}`);
      await tx.execute(sql`delete from receipt_shares c where c.contact_id = ${cid} and exists (select 1 from receipt_shares u where u.receipt_id = c.receipt_id and u.user_id = ${uid})`);
      await tx.execute(sql`update receipt_shares set user_id = ${uid}, contact_id = null where contact_id = ${cid}`);
      await tx.execute(sql`delete from line_item_shares c where c.contact_id = ${cid} and exists (select 1 from line_item_shares u where u.line_item_id = c.line_item_id and u.user_id = ${uid})`);
      await tx.execute(sql`update line_item_shares set user_id = ${uid}, contact_id = null where contact_id = ${cid}`);
      // What they covered, and whose things they usually do.
      const [was, is] = [contactWho(cid), userWho(uid)];
      await tx.execute(sql`update receipt_shares s set covered_by = (select array_agg(distinct w) from unnest(array_replace(s.covered_by, ${was}, ${is})) w) where ${was} = any(s.covered_by)`);
      await tx.update(schema.user).set({ coveredBy: is }).where(eq(schema.user.coveredBy, was));
      await tx.execute(sql`delete from settlements where (from_contact_id = ${cid} and to_user_id = ${uid}) or (from_user_id = ${uid} and to_contact_id = ${cid})`);
      await tx.execute(sql`update settlements set from_user_id = ${uid}, from_contact_id = null where from_contact_id = ${cid}`);
      await tx.execute(sql`update settlements set to_user_id = ${uid}, to_contact_id = null where to_contact_id = ${cid}`);
      // A receipt only for them is simply theirs now.
      const alone = await tx.execute<{ id: string }>(sql`select s.receipt_id as id from receipt_shares s group by s.receipt_id having count(*) = 1 and max(s.user_id) = ${uid} and bool_and(s.covered_by is null)`);
      const ids = alone.rows.map((x) => x.id);
      if (ids.length) {
        await tx.update(schema.receipts).set({ ownerId: uid, splitMode: null }).where(inArray(schema.receipts.id, ids));
        await tx.delete(schema.receiptShares).where(inArray(schema.receiptShares.receiptId, ids));
      }
      if (contact.settleGroupId) await tx.update(schema.user).set({ settleGroupId: contact.settleGroupId }).where(and(eq(schema.user.id, uid), isNull(schema.user.settleGroupId)));
      await tx.delete(schema.contacts).where(eq(schema.contacts.id, cid));
    });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ─── People who pay together ─────────────────────────────────────────────────

const Group = z.object({ id: uuid.nullable(), name, members: z.array(who).min(2).max(10) });

export async function saveGroup(raw: z.infer<typeof Group>): Promise<Result> {
  try {
    await assertUser("member");
    const v = Group.parse(raw);
    const people = await loadPeople();
    const members = [...new Set(v.members)];
    if (members.length < 2) return { ok: false, error: "Pick at least two people." };
    if (members.some((w) => !people.get(w)?.household)) return { ok: false, error: "Only people in the household can share a balance." };
    const taken = members.map((w) => people.get(w)!).find((p) => p.groupId && p.groupId !== v.id);
    if (taken) return { ok: false, error: `${taken.name} shares a balance with someone else already.` };
    await db.transaction(async (tx) => {
      const g = schema.settleGroups;
      const [saved] = v.id ? await tx.update(g).set({ name: v.name }).where(eq(g.id, v.id)).returning({ id: g.id }) : await tx.insert(g).values({ name: v.name }).returning({ id: g.id });
      if (!saved) throw new AuthError(403, "That's gone already.");
      const users = members.filter((w) => !isContact(w)).map((w) => w.slice(2));
      const contacts = members.filter(isContact).map((w) => w.slice(2));
      await tx.update(schema.user).set({ settleGroupId: null }).where(eq(schema.user.settleGroupId, saved.id));
      await tx.update(schema.contacts).set({ settleGroupId: null }).where(eq(schema.contacts.settleGroupId, saved.id));
      if (users.length) await tx.update(schema.user).set({ settleGroupId: saved.id }).where(inArray(schema.user.id, users));
      if (contacts.length) await tx.update(schema.contacts).set({ settleGroupId: saved.id }).where(inArray(schema.contacts.id, contacts));
    });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Everyone has their own balance again. */
export async function removeGroup(id: string): Promise<Result> {
  try {
    await assertUser("member");
    const gone = uuid.parse(id);
    await db.transaction(async (tx) => {
      await tx.delete(schema.settleGroups).where(eq(schema.settleGroups.id, gone));
      await tx.update(schema.user).set({ coveredBy: null }).where(eq(schema.user.coveredBy, `g:${gone}`));
    });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ─── Who covers whose things ─────────────────────────────────────────────────

/** Who usually pays for what this person buys, as a choice's key, or nobody. Receipts they add from now on start out that way. */
export async function setCoveredBy(key: string | null): Promise<Result> {
  try {
    const user = await assertUser("member");
    const me = userWho(user.id);
    const people = [...(await loadPeople()).values()].filter((p) => canPick(p, user.id)).map(toOption);
    if (key !== null && !covers(choices(people, me), people, me).some((c) => c.key === key)) return { ok: false, error: "Unknown person." };
    await db.update(schema.user).set({ coveredBy: key, updatedAt: new Date() }).where(eq(schema.user.id, user.id));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
