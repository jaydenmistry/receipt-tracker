import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/** Small key/value store for app state the worker and the UI share. */
export interface SettingsShape {
  /** Claude hit a plan usage limit; AI work resumes after this ISO time. */
  aiLimitedUntil: string | null;
  /** Last AI failure the admin should know about (auth, config). */
  aiLastError: { at: string; kind: string; message: string } | null;
  /** Last successful Claude call. */
  aiLastSuccessAt: string | null;
  /** Worker heartbeat. */
  workerSeenAt: string | null;
  /** Receipts at or above this confidence (and passing checks) file themselves. */
  confidenceThreshold: number;
  /** Web Push keys generated on first use when VAPID_* env vars aren't set. */
  vapidKeys: { publicKey: string; privateKey: string } | null;
  /** Admin's choice on the System page: Claude subscription, or the pay-per-use API key. */
  aiProviderChoice: "subscription" | "api";
  /** What the worker can actually use, published by the worker (the app container holds no AI credentials). */
  aiStatus: { provider: "subscription" | "api" | "off"; configured: boolean; apiKeyAvailable: boolean; model: string; at: string } | null;
  /** Email intake: last mailbox check, and recent messages that weren't filed. */
  emailStatus: {
    lastCheckAt: string | null;
    lastError: { at: string; message: string } | null;
    lastFiledAt: string | null;
    filed: number;
    notFiled: { at: string; from: string; subject: string; reason: string }[];
  };
}

const DEFAULTS: SettingsShape = {
  aiLimitedUntil: null,
  aiLastError: null,
  aiLastSuccessAt: null,
  workerSeenAt: null,
  confidenceThreshold: 0.75,
  vapidKeys: null,
  aiProviderChoice: "subscription",
  aiStatus: null,
  emailStatus: { lastCheckAt: null, lastError: null, lastFiledAt: null, filed: 0, notFiled: [] },
};

export async function getSetting<K extends keyof SettingsShape>(key: K): Promise<SettingsShape[K]> {
  const row = await db.query.settings.findFirst({ where: eq(schema.settings.key, key) });
  return row ? (row.value as SettingsShape[K]) : DEFAULTS[key];
}

export async function setSetting<K extends keyof SettingsShape>(key: K, value: SettingsShape[K]): Promise<void> {
  await db
    .insert(schema.settings)
    .values({ key, value: value as unknown })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value: value as unknown, updatedAt: new Date() } });
}
