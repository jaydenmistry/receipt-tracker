"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { APPEARANCES, type Appearance } from "@/lib/appearance";
import { db, schema } from "@/lib/db";
import { PERSON_COLORS } from "@/lib/people";
import { assertUser, AuthError } from "@/lib/session";

export type ActionResult = { ok: true } | { ok: false; error: string };

const Profile = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(60, "That name is too long."),
  color: z.string().refine((c) => PERSON_COLORS.includes(c), "Pick one of the colors."),
});

/** Name and color. Better Auth's own updateUser can't set color (input: false), so both go here. */
export async function updateProfile(raw: z.infer<typeof Profile>): Promise<ActionResult> {
  try {
    const user = await assertUser("viewer");
    const parsed = Profile.safeParse(raw);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
    await db.update(schema.user).set({ name: parsed.data.name, color: parsed.data.color, updatedAt: new Date() }).where(eq(schema.user.id, user.id));
    refresh();
    return { ok: true };
  } catch (err) {
    if (err instanceof AuthError) return { ok: false, error: err.message };
    console.error(err);
    return { ok: false, error: "Couldn't save. Try again." };
  }
}

/** Light, dark or follow the device, for this person on every device they use. */
export async function setAppearance(appearance: Appearance): Promise<ActionResult> {
  try {
    const user = await assertUser("viewer");
    const parsed = z.enum(APPEARANCES).safeParse(appearance);
    if (!parsed.success) return { ok: false, error: "Pick System, Light or Dark." };
    await db.update(schema.user).set({ appearance: parsed.data, updatedAt: new Date() }).where(eq(schema.user.id, user.id));
    refresh();
    return { ok: true };
  } catch (err) {
    if (err instanceof AuthError) return { ok: false, error: err.message };
    console.error(err);
    return { ok: false, error: "Couldn't save. Try again." };
  }
}
