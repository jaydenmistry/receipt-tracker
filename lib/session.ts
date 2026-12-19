import "server-only";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getAuth } from "@/lib/auth";
import { asAppearance, type Appearance } from "@/lib/appearance";
import { db, schema } from "@/lib/db";

export type Role = "admin" | "member" | "viewer";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  color: string;
  image: string | null;
  appearance: Appearance;
  tourSeen: boolean;
}

const RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2 };

export function asRole(v: unknown): Role {
  return v === "admin" || v === "viewer" ? v : "member";
}

export function hasRole(user: Pick<CurrentUser, "role">, min: Role): boolean {
  return RANK[user.role] >= RANK[min];
}

/**
 * The signed-in user, re-read from the database on every request (once per
 * render via React cache) so role changes and disabling apply immediately
 * rather than after the session cookie cache expires.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;
  const [u] = await db.select().from(schema.user).where(eq(schema.user.id, session.user.id)).limit(1);
  if (!u || u.disabled) return null;
  return { id: u.id, name: u.name, email: u.email, role: asRole(u.role), color: u.color, image: u.image, appearance: asAppearance(u.appearance), tourSeen: u.tourSeenAt !== null };
});

export async function requireUser(min: Role = "viewer"): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!hasRole(user, min)) redirect("/?denied=1");
  return user;
}

/** For route handlers and server actions: throws instead of redirecting. */
export class AuthError extends Error {
  constructor(
    readonly status: 401 | 403,
    message: string,
  ) {
    super(message);
  }
}

export async function assertUser(min: Role = "viewer"): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new AuthError(401, "Not signed in");
  if (!hasRole(user, min)) throw new AuthError(403, "Not allowed");
  return user;
}
