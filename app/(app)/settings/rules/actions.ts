"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { assertUser, AuthError } from "@/lib/session";

export type ActionResult = { ok: true } | { ok: false; error: string };

function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  if (err instanceof z.ZodError) return { ok: false, error: "Something about that didn't look right." };
  console.error(err);
  return { ok: false, error: "Couldn't save. Try again." };
}

export async function setRuleCategory(id: string, categoryId: string): Promise<ActionResult> {
  try {
    await assertUser("member");
    z.string().uuid().parse(id);
    z.string().uuid().parse(categoryId);
    const cat = await db.query.categories.findFirst({ where: eq(schema.categories.id, categoryId) });
    if (!cat || cat.archived) return { ok: false, error: "Pick a category that's in use." };
    // The category's own tax treatment comes along; a rule-specific one would be stale now.
    await db.update(schema.categoryRules).set({ categoryId, taxType: cat.taxType }).where(eq(schema.categoryRules.id, id));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Receipts already filed keep their category; only future ones stop following the rule. */
export async function deleteRule(id: string): Promise<ActionResult> {
  try {
    await assertUser("member");
    z.string().uuid().parse(id);
    await db.delete(schema.categoryRules).where(eq(schema.categoryRules.id, id));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
