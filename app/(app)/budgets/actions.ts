"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { setBudget } from "@/lib/budgets";
import { db, schema } from "@/lib/db";
import { parseMoney } from "@/lib/format";
import { assertUser, AuthError } from "@/lib/session";

export type ActionResult = { ok: true } | { ok: false; error: string };

function fail(err: unknown): ActionResult {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  console.error(err);
  return { ok: false, error: "Couldn't save. Try again." };
}

/** Empty amount (or 0) removes the budget. */
export async function saveBudget(categoryId: string | null, amount: string): Promise<ActionResult> {
  try {
    await assertUser("member");
    if (categoryId !== null && !z.string().uuid().safeParse(categoryId).success) return { ok: false, error: "Unknown category." };
    const cents = amount.trim() === "" ? null : parseMoney(amount);
    if (amount.trim() !== "" && (cents === null || cents < 0)) return { ok: false, error: "Enter an amount like 450." };
    if (cents !== null && cents > 100_000_000) return { ok: false, error: "That's a very big budget." };
    if (categoryId) {
      const cat = await db.query.categories.findFirst({ where: eq(schema.categories.id, categoryId) });
      if (!cat) return { ok: false, error: "Unknown category." };
    }
    await setBudget(categoryId, cents);
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function setSeriesDismissed(id: string, dismissed: boolean): Promise<ActionResult> {
  try {
    await assertUser("member");
    if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Unknown item." };
    await db.update(schema.recurringSeries).set({ dismissed, updatedAt: new Date() }).where(eq(schema.recurringSeries.id, id));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
