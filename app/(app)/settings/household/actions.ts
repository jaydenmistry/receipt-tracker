"use server";

import { and, count, eq, isNull, ne } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { createInvite, INVITE_TTL_DAYS, normalizeEmail } from "@/lib/invites";
import { sendInviteEmail } from "@/lib/mail";
import { assertUser, AuthError } from "@/lib/session";

export type ActionResult = { ok: true } | { ok: false; error: string };

const RoleSchema = z.enum(["admin", "member", "viewer"]);
const Email = z.string().trim().toLowerCase().email("Enter an email address.").max(254);

function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  if (err instanceof z.ZodError) return { ok: false, error: err.issues[0]?.message ?? "Check the form." };
  console.error(err);
  return { ok: false, error: "Couldn't save. Try again." };
}

/** Someone must always be able to administer the household. */
async function otherActiveAdmins(userId: string): Promise<number> {
  const [r] = await db
    .select({ n: count() })
    .from(schema.user)
    .where(and(eq(schema.user.role, "admin"), eq(schema.user.disabled, false), ne(schema.user.id, userId)));
  return r?.n ?? 0;
}

export async function setRole(userId: string, role: string): Promise<ActionResult> {
  try {
    await assertUser("admin");
    const r = RoleSchema.parse(role);
    const target = await db.query.user.findFirst({ where: eq(schema.user.id, userId) });
    if (!target) return { ok: false, error: "No such person." };
    if (target.role === "admin" && r !== "admin" && (await otherActiveAdmins(target.id)) === 0) {
      return { ok: false, error: "Make someone else an admin first; the household needs at least one." };
    }
    await db.update(schema.user).set({ role: r, updatedAt: new Date() }).where(eq(schema.user.id, target.id));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Disabling signs them out everywhere and stops their notifications; their receipts stay. */
export async function setDisabled(userId: string, disabled: boolean): Promise<ActionResult> {
  try {
    const me = await assertUser("admin");
    if (userId === me.id) return { ok: false, error: "You can't disable yourself." };
    const target = await db.query.user.findFirst({ where: eq(schema.user.id, userId) });
    if (!target) return { ok: false, error: "No such person." };
    if (disabled && target.role === "admin" && (await otherActiveAdmins(target.id)) === 0) {
      return { ok: false, error: "That's the only admin." };
    }
    await db.transaction(async (tx) => {
      await tx.update(schema.user).set({ disabled, updatedAt: new Date() }).where(eq(schema.user.id, target.id));
      if (disabled) {
        await tx.delete(schema.session).where(eq(schema.session.userId, target.id));
        await tx.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, target.id));
      }
    });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Returns the one-time link. Only its hash is stored, so it can't be shown again later. */
export async function inviteSomeone(emailRaw: string, roleRaw: string): Promise<{ ok: true; link: string; email: string; days: number; emailed: boolean } | { ok: false; error: string }> {
  try {
    const me = await assertUser("admin");
    const email = Email.parse(emailRaw);
    const role = RoleSchema.parse(roleRaw);
    const existing = await db.query.user.findFirst({ where: eq(schema.user.email, normalizeEmail(email)) });
    if (existing) return { ok: false, error: existing.disabled ? `${email} has an account that's disabled. Enable it instead.` : `${email} is already in the household.` };
    // A fresh invite replaces any earlier one for the same address.
    await db
      .update(schema.invites)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.invites.email, normalizeEmail(email)), isNull(schema.invites.revokedAt), isNull(schema.invites.acceptedAt)));
    const { token } = await createInvite({ email, role, createdById: me.id });
    const link = `${env.appUrl}/invite/${token}`;
    const emailed = await sendInviteEmail({ to: email, link, inviter: me.name, role, days: INVITE_TTL_DAYS });
    refresh();
    return { ok: true, link, email, days: INVITE_TTL_DAYS, emailed };
  } catch (err) {
    return fail(err);
  }
}

export async function revokeInvite(id: string): Promise<ActionResult> {
  try {
    await assertUser("admin");
    z.string().uuid().parse(id);
    await db.update(schema.invites).set({ revokedAt: new Date() }).where(eq(schema.invites.id, id));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Extra addresses a person forwards e-receipts from (for email ingest). */
export async function addAlias(userId: string, emailRaw: string): Promise<ActionResult> {
  try {
    await assertUser("admin");
    const email = Email.parse(emailRaw);
    const owner = await db.query.user.findFirst({ where: eq(schema.user.email, email) });
    if (owner) return { ok: false, error: `${email} is already ${owner.id === userId ? "their" : `${owner.name}'s`} sign-in address.` };
    const taken = await db.query.userAliases.findFirst({ where: eq(schema.userAliases.email, email) });
    if (taken) return { ok: false, error: `${email} is already listed${taken.userId === userId ? "" : " for someone else"}.` };
    await db.insert(schema.userAliases).values({ email, userId });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function removeAlias(email: string): Promise<ActionResult> {
  try {
    await assertUser("admin");
    await db.delete(schema.userAliases).where(eq(schema.userAliases.email, Email.parse(email)));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
