"use server";

import { randomUUID } from "node:crypto";
import { and, count, eq, isNull, ne } from "drizzle-orm";
import { refresh } from "next/cache";
import { renderSVG } from "uqr";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { createInvite, INVITE_TTL_DAYS, normalizeEmail } from "@/lib/invites";
import { pickUserColor } from "@/lib/people";
import { createPhoneCode } from "@/lib/phone-codes";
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

/** Disabling signs them out everywhere and stops their notifications and their Shortcut; their receipts stay. */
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
        await tx.delete(schema.uploadKeys).where(eq(schema.uploadKeys.userId, target.id));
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

const SetUp = z.object({
  who: z.union([z.object({ id: z.string().max(100) }), z.object({ name: z.string().trim().min(1, "Enter their name.").max(60), email: Email })]),
  /** A lost or replaced phone: sign out everything they're signed in on now. */
  signOutOthers: z.boolean(),
});

export interface PhoneSetup {
  id: string;
  userId: string;
  name: string;
  /** "48219037" */
  code: string;
  expiresAt: number;
  /** Where the phone goes first, and the same as a QR code. */
  link: string;
  qr: string;
}

/** A code that signs someone's phone in, making their account first if they're new. */
export async function setUpPhone(raw: z.infer<typeof SetUp>): Promise<{ ok: true; setup: PhoneSetup } | { ok: false; error: string }> {
  try {
    const me = await assertUser("admin");
    const v = SetUp.parse(raw);
    let person: { id: string; name: string };
    if ("id" in v.who) {
      const found = await db.query.user.findFirst({ where: eq(schema.user.id, v.who.id) });
      if (!found || found.disabled) return { ok: false, error: "No such person." };
      if (found.role === "admin") return { ok: false, error: "Admins sign in with a password, Google or a passkey. A code can’t open an admin’s account." };
      person = found;
      if (v.signOutOthers) {
        await db.delete(schema.session).where(eq(schema.session.userId, found.id));
        await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, found.id));
        await db.delete(schema.uploadKeys).where(eq(schema.uploadKeys.userId, found.id));
      }
    } else {
      const { name, email } = v.who;
      if (await db.query.user.findFirst({ where: eq(schema.user.email, email) })) return { ok: false, error: `${email} is already in the household. Pick them from the list.` };
      if (await db.query.userAliases.findFirst({ where: eq(schema.userAliases.email, email) })) return { ok: false, error: `${email} is listed as an address someone else forwards receipts from.` };
      const color = await pickUserColor();
      person = await db.transaction(async (tx) => {
        const [made] = await tx.insert(schema.user).values({ id: randomUUID(), name, email, emailVerified: true, role: "member", color }).returning();
        await tx.insert(schema.notificationPrefs).values({ userId: made!.id }).onConflictDoNothing();
        // An invite link to the same address has nothing left to do.
        await tx
          .update(schema.invites)
          .set({ revokedAt: new Date() })
          .where(and(eq(schema.invites.email, email), isNull(schema.invites.revokedAt), isNull(schema.invites.acceptedAt)));
        return made!;
      });
    }
    const made = await createPhoneCode({ userId: person.id, createdById: me.id });
    if (!made) return { ok: false, error: "Couldn’t make a code. Try again." };
    refresh();
    const link = `${env.appUrl}/setup`;
    return { ok: true, setup: { id: made.id, userId: person.id, name: person.name, code: made.code, expiresAt: made.expiresAt.getTime(), link, qr: `data:image/svg+xml,${encodeURIComponent(renderSVG(link, { border: 2 }))}` } };
  } catch (err) {
    return fail(err);
  }
}

/** Whether a code has been used, so the admin's screen can say so. */
export async function phoneCodeState(id: string): Promise<"live" | "used" | "over"> {
  await assertUser("admin");
  const c = await db.query.phoneCodes.findFirst({ where: eq(schema.phoneCodes.id, z.string().uuid().parse(id)) });
  return c?.usedAt ? "used" : !c || c.cancelledAt || c.expiresAt < new Date() ? "over" : "live";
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
