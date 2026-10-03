"use server";

import { and, eq, isNull } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { enqueue } from "@/lib/jobs";
import { assertUser, AuthError } from "@/lib/session";
import { getSetting, setSetting } from "@/lib/settings";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  if (err instanceof z.ZodError) return { ok: false, error: "Something about that didn't look right." };
  console.error(err);
  return { ok: false, error: "Couldn't do that. Try again." };
}

export async function setAiProvider(choice: "subscription" | "api"): Promise<ActionResult> {
  try {
    await assertUser("admin");
    z.enum(["subscription", "api"]).parse(choice);
    if (choice === "api") {
      const status = await getSetting("aiStatus");
      if (!status?.apiKeyAvailable) return { ok: false, error: "There's no API key on the server. Add RECEIPT_ANTHROPIC_API_KEY to the server's .env first." };
    }
    await setSetting("aiProviderChoice", choice);
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Every receipt that failed to read gets another go, like tapping "Read again" on each. */
export async function retryFailedReceipts(): Promise<ActionResult> {
  try {
    const user = await assertUser("admin");
    const r = schema.receipts;
    const failed = await db.select({ id: r.id }).from(r).where(and(eq(r.status, "failed"), isNull(r.deletedAt)));
    for (const { id } of failed) {
      await db.update(r).set({ status: "processing", lastError: null, updatedAt: new Date() }).where(eq(r.id, id));
      await db.insert(schema.receiptEvents).values({ receiptId: id, userId: user.id, type: "reread" });
      await enqueue("extract", { receiptId: id, force: true }, { dedupeKey: `extract:${id}`, maxAttempts: 4 });
    }
    refresh();
    return { ok: true, message: failed.length === 1 ? "1 receipt is being read again." : `${failed.length} receipts are being read again.` };
  } catch (err) {
    return fail(err);
  }
}
