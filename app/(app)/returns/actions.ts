"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { parseMoney } from "@/lib/format";
import { canEdit, findReceipt } from "@/lib/receipts/access";
import { validDate } from "@/lib/receipts/derive";
import { todayIso } from "@/lib/receipts/extract";
import { addReturn, closeReturn, deleteReturn, dropOff, expect, filePaper, makeReceipt, notThis, notYet, type ReturnFields, reopenReturn, restoreReturn, saveReturn, sayWhich, setReturnPrivate, settleAgain, takeRefund, undoDropOff } from "@/lib/send-backs";
import { OUTCOMES } from "@/lib/send-backs/logic";
import { lookForRefunds } from "@/lib/send-backs/money";
import { BLANK } from "@/lib/send-backs/paper";
import { assertUser, AuthError } from "@/lib/session";

export type Result<T = unknown> = ({ ok: true } & T) | { ok: false; error: string };

const GONE = "That return isn’t here any more.";
const uuid = z.string().uuid();
const words = (max: number) =>
  z
    .string()
    .max(max)
    .transform((x) => x.trim() || null);

/** Said as it is to whoever typed it. */
class Mistake extends Error {}

function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof AuthError || err instanceof Mistake) return { ok: false, error: err.message };
  if (err instanceof z.ZodError) return { ok: false, error: "Something there can’t be saved. Check it and try again." };
  console.error(err);
  return { ok: false, error: "Couldn’t save. Try again." };
}

/** Does it as the person signed in, and draws the page again. */
async function act(work: (userId: string) => Promise<unknown>): Promise<Result> {
  try {
    const user = await assertUser("member");
    if (!(await work(user.id))) return { ok: false, error: GONE };
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** A day that has been, or today. */
const pastDay = (raw: string) => {
  const day = validDate(raw);
  return day && day <= todayIso() ? day : todayIso();
};
/** Nothing typed is no amount; something that isn't one is a mistake. */
const cents = (raw: string): number | null => {
  if (!raw.trim()) return null;
  const n = parseMoney(raw);
  if (n === null || n <= 0) throw new Mistake("That isn’t an amount.");
  return n;
};

const Fields = z.object({ store: words(100), what: words(200), sendBy: z.string().max(10), takeTo: words(100), returnNumber: words(60), orderNumber: words(60), trackingNumber: words(60), notes: words(1000) });
export type FieldsInput = z.input<typeof Fields>;

export async function createReturn(raw: { store: string; what: string; sendBy: string; amount: string; isPrivate: boolean }): Promise<Result<{ id: string }>> {
  try {
    const user = await assertUser("member");
    const x = z.object({ store: words(100), what: words(200), sendBy: z.string().max(10), amount: z.string().max(20), isPrivate: z.boolean() }).parse(raw);
    if (!x.what && !x.store) return { ok: false, error: "Say what it is, or where it goes." };
    const id = await addReturn(user.id, { store: x.store, items: x.what ? [{ name: x.what, quantity: 1 }] : [], sendBy: validDate(x.sendBy), expectedCents: cents(x.amount), isPrivate: x.isPrivate });
    return { ok: true, id };
  } catch (err) {
    return fail(err);
  }
}

/** `items`: what was there. A new name for the first keeps what its slip says. */
export async function updateReturn(id: string, raw: FieldsInput, items: ReturnFields["items"]): Promise<Result> {
  return act(async (userId) => {
    const { what, ...x } = Fields.parse(raw);
    const had = z.array(z.object({ name: z.string().max(300), printed: z.string().max(300).nullish(), quantity: z.number().int().min(1).max(999) })).max(30).parse(items);
    const now = what ? [{ ...(had[0] ?? { quantity: 1 }), name: what }, ...had.slice(1)] : had.slice(1);
    const ok = await saveReturn(userId, uuid.parse(id), { ...x, items: now, sendBy: validDate(x.sendBy) });
    await lookForRefunds();
    return ok;
  });
}

/** What should come back: typed, or the amount of a charge. */
export async function setExpected(id: string, amount: string, chargeId: string | null): Promise<Result> {
  return act(async (userId) => {
    const ok = await expect(userId, uuid.parse(id), cents(amount), uuid.nullable().parse(chargeId));
    await lookForRefunds();
    return ok;
  });
}

/** Dropped off, with no photo of it. With one it goes through app/api/receipts. */
export async function markDropped(ids: string[], on: string): Promise<Result> {
  return act((userId) => dropOff(userId, z.array(uuid).min(1).max(50).parse(ids), pastDay(on)));
}

export async function undoDropped(ids: string[]): Promise<Result> {
  return act(async (userId) => {
    await undoDropOff(userId, z.array(uuid).max(50).parse(ids));
    return true;
  });
}

export async function refundCame(id: string, amount: string, on: string): Promise<Result> {
  return act((userId) => closeReturn(userId, uuid.parse(id), "refunded", { cents: cents(amount), on: pastDay(on) }));
}

/** One of the refunds the page found. */
export async function refundIs(id: string, moneyId: string): Promise<Result> {
  return act((userId) => takeRefund(userId, uuid.parse(id), uuid.parse(moneyId)));
}

/** None of the ones it found. */
export async function refundIsnt(id: string, moneyIds: string[]): Promise<Result> {
  return act((userId) => notThis(userId, uuid.parse(id), z.array(uuid).min(1).max(20).parse(moneyIds)));
}

/** Over without money: kept, or they sent another one. */
export async function endReturn(id: string, how: string): Promise<Result> {
  return act((userId) => closeReturn(userId, uuid.parse(id), z.enum(OUTCOMES).parse(how), { cents: null, on: todayIso() }));
}

export async function reopen(id: string): Promise<Result> {
  return act((userId) => reopenReturn(userId, uuid.parse(id)));
}

export async function waitMore(id: string, contacted: boolean): Promise<Result> {
  return act((userId) => notYet(userId, uuid.parse(id), contacted));
}

export async function chargeIsFine(id: string): Promise<Result> {
  return act((userId) => settleAgain(userId, uuid.parse(id)));
}

/** What a drop-off receipt is for. None: it's for one that isn't here. */
export async function chooseWhich(id: string, ids: string[]): Promise<Result> {
  let to: string | null;
  try {
    const user = await assertUser("member");
    to = await sayWhich(user.id, uuid.parse(id), z.array(uuid).max(50).parse(ids));
    if (!to) return { ok: false, error: GONE };
    await lookForRefunds();
  } catch (err) {
    return fail(err);
  }
  if (to !== id) redirect(`/returns/${to}`);
  refresh();
  return { ok: true };
}

export async function setPrivate(id: string, on: boolean): Promise<Result> {
  return act((userId) => setReturnPrivate(userId, uuid.parse(id), on));
}

/** From its own page, so it goes back to the list in the same round trip. */
export async function removeReturn(id: string): Promise<Result> {
  try {
    const user = await assertUser("member");
    if (!(await deleteReturn(user.id, uuid.parse(id)))) return { ok: false, error: GONE };
  } catch (err) {
    return fail(err);
  }
  redirect("/returns");
}

export async function bringBack(id: string): Promise<Result> {
  return act(async (userId) => {
    await restoreReturn(userId, uuid.parse(id));
    return true;
  });
}

/** A photo taken for a receipt, or for nothing at all, that's about a return. */
export async function turnIntoReturn(receiptId: string): Promise<Result> {
  let to: string;
  try {
    const user = await assertUser("member");
    const receipt = await findReceipt(uuid.parse(receiptId));
    if (!receipt || !canEdit(receipt, user)) return { ok: false, error: "This receipt isn’t here any more." };
    const filed = await filePaper(receipt.id, { ...BLANK, store: receipt.merchantName }, user.id);
    if (!filed) return { ok: false, error: "This receipt isn’t here any more." };
    to = filed.ids[0]!;
  } catch (err) {
    return fail(err);
  }
  redirect(`/returns/${to}`);
}

export async function turnIntoReceipt(id: string): Promise<Result> {
  let to: string | null;
  try {
    const user = await assertUser("member");
    to = await makeReceipt(user.id, uuid.parse(id));
    if (!to) return { ok: false, error: "There’s no photo of a receipt here." };
  } catch (err) {
    return fail(err);
  }
  redirect(`/receipts/${to}`);
}
