import "server-only";
import { eq, inArray, sql } from "drizzle-orm";
import { generateVAPIDKeys, sendNotification, WebPushError } from "web-push";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { getSetting } from "@/lib/settings";
import type { PushMessage } from "./messages";

/**
 * Web Push delivery. Keys come from VAPID_* env vars when set; otherwise
 * they are generated once and kept in the settings table, so a restore from
 * backup keeps every phone's subscription working.
 */

export async function getVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const fromEnv = env.vapid;
  if (fromEnv) return fromEnv;
  const stored = await getSetting("vapidKeys");
  if (stored) return stored;
  // First use. Two processes may race here: insert-if-absent, then read back
  // whichever pair won.
  await db.insert(schema.settings).values({ key: "vapidKeys", value: generateVAPIDKeys() }).onConflictDoNothing();
  const won = await getSetting("vapidKeys");
  if (!won) throw new Error("couldn't store push keys");
  return won;
}

/** A subscription is dropped after this many failed sends in a row. */
const MAX_FAILURES = 5;

export interface SendResult {
  sent: number;
  removed: number;
  failed: number;
}

export async function sendPush(userIds: string[], message: PushMessage, opts: { urgency?: "low" | "normal" | "high" } = {}): Promise<SendResult> {
  const result: SendResult = { sent: 0, removed: 0, failed: 0 };
  if (userIds.length === 0) return result;
  const subs = await db.select().from(schema.pushSubscriptions).where(inArray(schema.pushSubscriptions.userId, userIds));
  if (subs.length === 0) return result;
  const keys = await getVapidKeys();
  const vapidDetails = { subject: env.vapidSubject, publicKey: keys.publicKey, privateKey: keys.privateKey };
  const payload = JSON.stringify(message);

  await Promise.all(
    subs.map(async (s) => {
      try {
        await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          vapidDetails,
          TTL: 60 * 60 * 24,
          urgency: opts.urgency ?? "normal",
          timeout: 15_000,
        });
        result.sent += 1;
        await db.update(schema.pushSubscriptions).set({ failures: 0, lastSuccessAt: new Date() }).where(eq(schema.pushSubscriptions.id, s.id));
      } catch (err) {
        const status = err instanceof WebPushError ? err.statusCode : 0;
        // 404/410: the browser unsubscribed or the app was uninstalled.
        if (status === 404 || status === 410 || s.failures + 1 >= MAX_FAILURES) {
          await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, s.id));
          result.removed += 1;
        } else {
          await db
            .update(schema.pushSubscriptions)
            .set({ failures: sql`${schema.pushSubscriptions.failures} + 1` })
            .where(eq(schema.pushSubscriptions.id, s.id));
          result.failed += 1;
          console.warn(JSON.stringify({ msg: "push failed", status, endpointHost: safeHost(s.endpoint) }));
        }
      }
    }),
  );
  return result;
}

/** Admin alerts can also go to a Discord channel. Best effort. */
export async function sendDiscord(title: string, body: string): Promise<boolean> {
  const url = env.discordWebhookUrl;
  if (!url) return false;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "Receipts", content: `**${title}**\n${body}`.slice(0, 1900), allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function safeHost(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return "?";
  }
}
