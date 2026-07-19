import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/** Cookie the invite page sets so sign-up (email OR Google) can prove it holds an invite. */
export const INVITE_COOKIE = "rt_invite";
export const INVITE_TTL_DAYS = 7;

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** A live invite: not accepted, not revoked, not expired. */
export async function findLiveInviteByToken(token: string) {
  if (!token || token.length > 200) return null;
  const [row] = await db
    .select()
    .from(schema.invites)
    .where(
      and(
        eq(schema.invites.tokenHash, hashToken(token)),
        isNull(schema.invites.acceptedAt),
        isNull(schema.invites.revokedAt),
        gt(schema.invites.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function createInvite(input: { email: string; role: string; createdById: string | null }) {
  const token = newToken();
  const [row] = await db
    .insert(schema.invites)
    .values({
      email: normalizeEmail(input.email),
      role: input.role,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000),
      createdById: input.createdById,
    })
    .returning();
  return { invite: row!, token };
}

export function readCookie(header: string | null | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    if (part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}
