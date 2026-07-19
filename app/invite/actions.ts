"use server";

import { cookies } from "next/headers";
import { env } from "@/lib/env";
import { INVITE_COOKIE, findLiveInviteByToken } from "@/lib/invites";

/**
 * Validates the invite token and stores it in an httpOnly cookie, which the
 * Better Auth user-creation hook reads. Lax, so it survives the top-level
 * redirect back from Google.
 */
export async function armInvite(token: string): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  const invite = await findLiveInviteByToken(token);
  if (!invite) return { ok: false, error: "This invite link has expired or was already used." };
  (await cookies()).set(INVITE_COOKIE, token, {
    httpOnly: true,
    secure: env.appUrl.startsWith("https://"),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60,
  });
  return { ok: true, email: invite.email };
}
