"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { DEFAULT_PREFS, type PrefKey } from "@/lib/notify/messages";
import { sendPush } from "@/lib/notify/push";
import { assertUser, AuthError } from "@/lib/session";

const PrefKeySchema = z.enum(Object.keys(DEFAULT_PREFS) as [PrefKey, ...PrefKey[]]);

export async function setNotificationPref(key: PrefKey, value: boolean): Promise<boolean> {
  try {
    const user = await assertUser("viewer");
    const k = PrefKeySchema.parse(key);
    if (k === "systemAlerts" && user.role !== "admin") return false;
    await db
      .insert(schema.notificationPrefs)
      .values({ userId: user.id, [k]: Boolean(value) })
      .onConflictDoUpdate({ target: schema.notificationPrefs.userId, set: { [k]: Boolean(value), updatedAt: new Date() } });
    refresh();
    return true;
  } catch (err) {
    if (!(err instanceof AuthError) && !(err instanceof z.ZodError)) console.error(err);
    return false;
  }
}

export async function sendTestNotification(): Promise<{ ok: boolean; message: string }> {
  try {
    const user = await assertUser("viewer");
    const r = await sendPush([user.id], { title: "Notifications are on", body: "This is what a heads-up from Receipts looks like.", url: "/settings/notifications", tag: "test" });
    if (r.sent > 0) return { ok: true, message: `Sent to ${r.sent === 1 ? "1 device" : `${r.sent} devices`}.` };
    if (r.removed > 0) return { ok: false, message: "That device's subscription had expired and was removed. Turn notifications on again." };
    return { ok: false, message: "No device has notifications turned on yet." };
  } catch (err) {
    if (!(err instanceof AuthError)) console.error(err);
    return { ok: false, message: "Couldn't send. Try again." };
  }
}

export async function removeDevice(id: string): Promise<boolean> {
  try {
    const user = await assertUser("viewer");
    if (!z.string().uuid().safeParse(id).success) return false;
    await db.delete(schema.pushSubscriptions).where(and(eq(schema.pushSubscriptions.id, id), eq(schema.pushSubscriptions.userId, user.id)));
    refresh();
    return true;
  } catch {
    return false;
  }
}
