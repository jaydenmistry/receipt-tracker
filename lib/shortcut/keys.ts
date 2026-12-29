import "server-only";
import { and, count, eq, gt, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { hashToken, newToken } from "@/lib/invites";
import { keyFrom, uploadLink } from "./link";

const k = schema.uploadKeys;
const r = schema.receipts;

/** Makes someone's link, replacing the one they had. It can't be shown again: only a hash of its key is kept. */
export async function makeUploadLink(userId: string): Promise<string> {
  const key = newToken();
  const fresh = { keyHash: hashToken(key), lastUsedAt: null, createdAt: new Date() };
  await db
    .insert(k)
    .values({ userId, ...fresh })
    .onConflictDoUpdate({ target: k.userId, set: fresh });
  return uploadLink(env.appUrl, key);
}

/** Whose key this is, as long as they can still add receipts. */
export async function keyHolder(authorization: string | null): Promise<string | null> {
  const key = keyFrom(authorization);
  if (!key) return null;
  const [hit] = await db
    .update(k)
    .set({ lastUsedAt: new Date() })
    .from(schema.user)
    .where(and(eq(k.keyHash, hashToken(key)), eq(schema.user.id, k.userId), eq(schema.user.disabled, false), ne(schema.user.role, "viewer")))
    .returning({ userId: k.userId });
  return hit?.userId ?? null;
}

/** Every receipt gets read by Claude: a link that got into the wrong hands can only waste so much of that. */
export const MOST_AN_HOUR = 100;
export async function enoughForNow(userId: string): Promise<boolean> {
  const [x] = await db
    .select({ n: count() })
    .from(r)
    .where(and(eq(r.uploadedById, userId), eq(r.source, "shortcut"), gt(r.createdAt, new Date(Date.now() - 3_600_000))));
  return (x?.n ?? 0) >= MOST_AN_HOUR;
}
