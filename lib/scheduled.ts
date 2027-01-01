import "server-only";
import { and, eq, gte, inArray, isNotNull, isNull, not, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { enqueue } from "@/lib/jobs";
import { addDays } from "@/lib/receipts/derive";
import { todayIso } from "@/lib/receipts/extract";
import { wentBack } from "@/lib/returns";
import { lookForRefunds } from "@/lib/send-backs/money";
import { reminderDue } from "@/lib/send-backs/logic";
import { detectSeries } from "@/lib/spending/recurring";

const r = schema.receipts;

function daysUntil(today: string, date: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** Daily: find merchants the household pays on a rhythm (shared receipts only). */
export async function runRecurringDetection(): Promise<{ series: number }> {
  const today = todayIso();
  const rows = await db
    .select({ merchantId: r.merchantId, merchantName: r.merchantName, date: r.purchaseDate, cents: r.totalCents, categoryId: r.categoryId })
    .from(r)
    .where(
      and(
        isNull(r.deletedAt),
        eq(r.visibility, "household"),
        inArray(r.status, ["filed", "needs_review"]),
        isNotNull(r.merchantId),
        isNotNull(r.totalCents),
        gte(r.purchaseDate, addDays(today, -400)),
      ),
    )
    .orderBy(r.purchaseDate);

  const byMerchant = new Map<string, typeof rows>();
  for (const row of rows) byMerchant.set(row.merchantId!, [...(byMerchant.get(row.merchantId!) ?? []), row]);

  const found: string[] = [];
  for (const [merchantId, list] of byMerchant) {
    const s = detectSeries(
      list.map((x) => ({ date: x.date!, cents: x.cents! })),
      today,
    );
    if (!s) continue;
    found.push(merchantId);
    const last = list[list.length - 1]!;
    const values = { ...s, merchantName: last.merchantName ?? "Unknown", categoryId: last.categoryId, updatedAt: new Date() };
    await db
      .insert(schema.recurringSeries)
      .values({ merchantId, ...values })
      .onConflictDoUpdate({ target: schema.recurringSeries.merchantId, set: values });
  }
  // Series that no longer hold up go away (unless someone dismissed them, which we remember).
  await db
    .delete(schema.recurringSeries)
    .where(and(eq(schema.recurringSeries.dismissed, false), found.length ? notInArray(schema.recurringSeries.merchantId, found) : sql`true`));
  return { series: found.length };
}

/** Daily: nudge people before return windows close and warranties run out. */
export async function runReminders(): Promise<{ sent: number }> {
  const today = todayIso();
  const rows = await db
    .select({ w: schema.warranties, ownerId: r.ownerId, uploadedById: r.uploadedById, merchantName: r.merchantName })
    .from(schema.warranties)
    .innerJoin(r, eq(r.id, schema.warranties.receiptId))
    .where(and(eq(schema.warranties.status, "active"), isNull(r.deletedAt), not(wentBack)));

  let sent = 0;
  for (const { w, ownerId, uploadedById, merchantName } of rows) {
    const due: { stage: string; kind: "return_reminder" | "warranty_reminder"; date: string; days: number }[] = [];
    if (w.returnBy && !w.returnClosedAt) {
      const d = daysUntil(today, w.returnBy);
      if (d >= 0 && d <= 2) due.push({ stage: "return:2", kind: "return_reminder", date: w.returnBy, days: d });
      else if (d >= 3 && d <= 7) due.push({ stage: "return:7", kind: "return_reminder", date: w.returnBy, days: d });
    }
    if (w.warrantyUntil) {
      const d = daysUntil(today, w.warrantyUntil);
      if (d >= 0 && d <= 30) due.push({ stage: "warranty:30", kind: "warranty_reminder", date: w.warrantyUntil, days: d });
    }
    for (const item of due.filter((x) => !w.remindersSent.includes(x.stage))) {
      const userIds = [...new Set([ownerId, uploadedById].filter((x): x is string => Boolean(x)))];
      await enqueue("notify", {
        kind: item.kind,
        receiptId: w.receiptId,
        itemName: w.itemName,
        merchantName,
        date: item.date,
        days: item.days,
        userIds,
      });
      await db
        .update(schema.warranties)
        .set({ remindersSent: sql`array_append(${schema.warranties.remindersSent}, ${item.stage})`, updatedAt: new Date() })
        .where(eq(schema.warranties.id, w.id));
      sent += 1;
    }
  }
  return { sent };
}

/** Daily: what's due to go back to a store, and refunds that are taking long. Each is said once. */
export async function runReturnReminders(): Promise<{ sent: number }> {
  await lookForRefunds();
  const today = todayIso();
  const s = schema.sendBacks;
  let sent = 0;
  for (const x of await db.select().from(s).where(and(isNull(s.deletedAt), isNull(s.outcome)))) {
    const due = reminderDue(x, today);
    if (!due || x.remindersSent.includes(due.stage)) continue;
    await enqueue("notify", { kind: "send_back", about: due.about, sendBackId: x.id, days: due.days });
    await db
      .update(s)
      .set({ remindersSent: sql`array_append(${s.remindersSent}, ${due.stage})` })
      .where(eq(s.id, x.id));
    sent += 1;
  }
  return { sent };
}
