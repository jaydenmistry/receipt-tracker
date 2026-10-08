"use server";

import { z } from "zod";
import { enqueue } from "@/lib/jobs";
import { assertUser, AuthError } from "@/lib/session";

export type ActionResult = { ok: true } | { ok: false; error: string };

/** Admin: write (or rewrite) a month's report now. No push for these. */
export async function writeReport(month: string): Promise<ActionResult> {
  try {
    await assertUser("admin");
    z.string().regex(/^\d{4}-\d{2}$/).parse(month);
    await enqueue("insights", { month, notify: false }, { dedupeKey: `insights:${month}`, maxAttempts: 3 });
    return { ok: true };
  } catch (err) {
    if (err instanceof AuthError) return { ok: false, error: err.message };
    console.error(err);
    return { ok: false, error: "Couldn't start it. Try again." };
  }
}
