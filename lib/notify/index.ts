import "server-only";
import { and, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { enqueue } from "@/lib/jobs";
import { titleOf } from "@/lib/send-backs/logic";
import { buildMessage, DEFAULT_PREFS, isNotifyPayload, PREF_FOR_KIND, type NotifyPayload, type ReceiptContext } from "./messages";
import { sendDiscord, sendPush, type SendResult } from "./push";

/** Who a notification is for, before preferences. */
async function recipients(p: NotifyPayload): Promise<string[]> {
  const active = (where = eq(schema.user.disabled, false)) => db.select({ id: schema.user.id }).from(schema.user).where(where);
  switch (p.kind) {
    case "receipt_filed":
    case "review_needed":
    case "bank_login":
    case "send_back_added":
    case "send_back_which":
      return [p.userId];
    case "send_back": {
      const x = await db.query.sendBacks.findFirst({ where: eq(schema.sendBacks.id, p.sendBackId), columns: { visibility: true, addedById: true } });
      if (x?.visibility === "private") return x.addedById ? [x.addedById] : [];
      // Everyone who can do something about it.
      return (await active(and(eq(schema.user.disabled, false), ne(schema.user.role, "viewer")))).map((u) => u.id);
    }
    case "return_reminder":
    case "warranty_reminder":
      return p.userIds;
    case "budget_alert":
    case "monthly_report":
      return (await active()).map((u) => u.id);
    case "system":
      return (await active(and(eq(schema.user.disabled, false), eq(schema.user.role, "admin")))).map((u) => u.id);
  }
}

async function wantsIt(userIds: string[], p: NotifyPayload): Promise<string[]> {
  if (userIds.length === 0) return [];
  const pref = PREF_FOR_KIND[p.kind];
  const [rows, users] = await Promise.all([
    db.select().from(schema.notificationPrefs).where(inArray(schema.notificationPrefs.userId, userIds)),
    db.select({ id: schema.user.id, disabled: schema.user.disabled }).from(schema.user).where(inArray(schema.user.id, userIds)),
  ]);
  const prefs = new Map(rows.map((r) => [r.userId, r]));
  const enabled = new Set(users.filter((u) => !u.disabled).map((u) => u.id));
  return userIds.filter((id) => enabled.has(id) && (prefs.get(id)?.[pref] ?? DEFAULT_PREFS[pref]));
}

async function receiptContext(receiptId: string): Promise<ReceiptContext | null> {
  const r = await db.query.receipts.findFirst({ where: eq(schema.receipts.id, receiptId) });
  if (!r || r.deletedAt) return null;
  const cat = r.categoryId ? await db.query.categories.findFirst({ where: eq(schema.categories.id, r.categoryId) }) : null;
  return {
    merchantName: r.merchantName,
    totalCents: r.totalCents,
    purchaseDate: r.purchaseDate,
    categoryName: cat?.name ?? null,
    reviewReasons: r.reviewReasons ?? [],
  };
}

/** Worker handler for "notify" jobs. */
export async function runNotify(payload: unknown): Promise<SendResult & { skipped?: string }> {
  if (!isNotifyPayload(payload)) return { sent: 0, removed: 0, failed: 0, skipped: "bad payload" };
  let ctx: ReceiptContext | null = null;
  if ("receiptId" in payload) {
    ctx = await receiptContext(payload.receiptId);
    // Deleted since the job was queued, or re-read and already reviewed.
    if (!ctx) return { sent: 0, removed: 0, failed: 0, skipped: "receipt gone" };
  }
  const back = "sendBackId" in payload ? await db.query.sendBacks.findFirst({ where: eq(schema.sendBacks.id, payload.sendBackId) }) : null;
  if ("sendBackId" in payload && (!back || back.deletedAt)) return { sent: 0, removed: 0, failed: 0, skipped: "return gone" };
  const found = back?.maybeChargeId ? await db.query.bankCharges.findFirst({ where: eq(schema.bankCharges.id, back.maybeChargeId), columns: { amountCents: true } }) : null;
  // Answered before this went out.
  if (payload.kind === "send_back" && payload.about === "found" && !found) return { sent: 0, removed: 0, failed: 0, skipped: "answered already" };
  const message = buildMessage(payload, ctx, back && { ...back, title: titleOf(back), foundCents: found ? -found.amountCents : null });
  if (payload.kind === "system") await sendDiscord(message.title, message.body);
  const to = await wantsIt(await recipients(payload), payload);
  return sendPush(to, message, { urgency: payload.kind === "return_reminder" || payload.kind === "send_back" || payload.kind === "system" ? "high" : "normal" });
}

/**
 * Tell admins something needs attention (AI sign-in expired, backups failing).
 * The key collapses repeats: one alert per key per day.
 */
export async function notifySystem(key: string, title: string, body: string, url?: string): Promise<void> {
  const dedupeKey = `system:${key}:${new Date().toISOString().slice(0, 10)}`;
  // The queue's own dedupe only covers pending jobs; also skip one that already ran today.
  const already = await db.query.jobs.findFirst({ where: eq(schema.jobs.dedupeKey, dedupeKey), columns: { id: true } });
  if (already) return;
  await enqueue("notify", { kind: "system", title, body, url }, { dedupeKey });
}
