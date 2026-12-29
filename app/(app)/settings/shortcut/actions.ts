"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { db, schema } from "@/lib/db";
import { assertUser, AuthError } from "@/lib/session";
import { makeUploadLink } from "@/lib/shortcut/keys";

function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  console.error(err);
  return { ok: false, error: "That didn’t work. Try again." };
}

/** Theirs from now on. Any Shortcut with the link they had stops working. */
export async function newLink(): Promise<{ ok: true; link: string } | { ok: false; error: string }> {
  try {
    const user = await assertUser("member");
    const link = await makeUploadLink(user.id);
    refresh();
    return { ok: true, link };
  } catch (err) {
    return fail(err);
  }
}

export async function turnOff(): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const user = await assertUser("viewer");
    await db.delete(schema.uploadKeys).where(eq(schema.uploadKeys.userId, user.id));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
