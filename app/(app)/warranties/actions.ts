"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { canEdit, findReceipt } from "@/lib/receipts/access";
import { validDate } from "@/lib/receipts/derive";
import { assertUser, AuthError } from "@/lib/session";

export type ActionResult = { ok: true } | { ok: false; error: string };

function fail(err: unknown): ActionResult {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  console.error(err);
  return { ok: false, error: "Couldn't save. Try again." };
}

async function editableReceipt(receiptId: string) {
  const user = await assertUser("member");
  const receipt = await findReceipt(receiptId);
  if (!receipt || !canEdit(receipt, user)) throw new AuthError(403, "You can't change this receipt.");
  return receipt;
}

const TrackInput = z.object({
  receiptId: z.string().uuid(),
  itemName: z.string().trim().min(1).max(200),
  returnBy: z.string(),
  warrantyUntil: z.string(),
});

export async function trackPurchase(raw: z.infer<typeof TrackInput>): Promise<ActionResult> {
  try {
    const input = TrackInput.parse(raw);
    const receipt = await editableReceipt(input.receiptId);
    const returnBy = validDate(input.returnBy);
    const warrantyUntil = validDate(input.warrantyUntil);
    if (!returnBy && !warrantyUntil) return { ok: false, error: "Add a return-by date, a warranty end date, or both." };
    await db.insert(schema.warranties).values({
      receiptId: receipt.id,
      itemName: input.itemName,
      purchaseDate: receipt.purchaseDate,
      returnBy,
      warrantyUntil,
    });
    refresh();
    return { ok: true };
  } catch (err) {
    if (err instanceof z.ZodError) return { ok: false, error: "Give it a name." };
    return fail(err);
  }
}

/**
 * What became of it. "kept": the return window is over, and a warranty goes
 * on. "returned": it's gone, so there's nothing left to track. "stop": no
 * more reminders about it.
 */
export type Outcome = "kept" | "returned" | "stop";

export async function closeTracking(id: string, how: Outcome): Promise<ActionResult> {
  return updateTracking(id, (w) => (how === "returned" ? { status: "returned" } : how === "kept" && w.warrantyUntil ? { returnClosedAt: new Date() } : { status: "dismissed" }));
}

/** Tracks it again. `after` "stop", a return settled before that stays settled. */
export async function reopenTracking(id: string, after: Outcome = "kept"): Promise<ActionResult> {
  return updateTracking(id, () => ({ status: "active", ...(after === "stop" ? {} : { returnClosedAt: null }) }));
}

async function updateTracking(
  id: string,
  change: (w: typeof schema.warranties.$inferSelect) => Partial<typeof schema.warranties.$inferInsert>,
): Promise<ActionResult> {
  try {
    if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Unknown item." };
    const w = await db.query.warranties.findFirst({ where: eq(schema.warranties.id, id) });
    if (!w) return { ok: false, error: "Unknown item." };
    await editableReceipt(w.receiptId);
    await db
      .update(schema.warranties)
      .set({ ...change(w), updatedAt: new Date() })
      .where(eq(schema.warranties.id, id));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
