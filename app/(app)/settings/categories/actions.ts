"use server";

import { and, eq, isNull, max, ne } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { CATEGORY_COLORS, CATEGORY_ICON_NAMES } from "@/lib/category-style";
import { db, schema } from "@/lib/db";
import { assertUser, AuthError } from "@/lib/session";
import { isTaxType } from "@/lib/taxes";

export type ActionResult = { ok: true } | { ok: false; error: string };

const c = schema.categories;

const Input = z.object({
  id: z.string().uuid().optional(),
  parentId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1, "Give it a name.").max(40, "Keep the name under 40 characters."),
  icon: z.string().refine((v) => CATEGORY_ICON_NAMES.includes(v), "Pick one of the icons."),
  color: z.string().refine((v) => CATEGORY_COLORS.includes(v), "Pick one of the colors.").optional(),
  taxType: z
    .string()
    .nullable()
    .refine((v) => v === null || isTaxType(v), "Unknown tax type."),
});

function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  if (err instanceof z.ZodError) return { ok: false, error: err.issues[0]?.message ?? "Check the form." };
  console.error(err);
  return { ok: false, error: "Couldn't save. Try again." };
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "category"
  );
}

async function uniqueSlug(base: string, exceptId?: string): Promise<string> {
  for (let n = 1; n < 100; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const taken = await db.query.categories.findFirst({ where: exceptId ? and(eq(c.slug, slug), ne(c.id, exceptId)) : eq(c.slug, slug), columns: { id: true } });
    if (!taken) return slug;
  }
  return `${base}-${Date.now()}`;
}

export async function saveCategory(raw: z.input<typeof Input>): Promise<ActionResult> {
  try {
    await assertUser("admin");
    const input = Input.parse(raw);
    const parentId = input.parentId ?? null;
    let parent: typeof c.$inferSelect | undefined;
    if (parentId) {
      parent = await db.query.categories.findFirst({ where: eq(c.id, parentId) });
      if (!parent || parent.parentId) return { ok: false, error: "Subcategories can only go one level deep." };
    }
    // Names are unique among siblings, so the filing dropdown never shows two of the same.
    const siblingsOf = parentId ? eq(c.parentId, parentId) : isNull(c.parentId);
    const siblings = await db.query.categories.findMany({ where: siblingsOf });
    const clash = siblings.find((s) => s.id !== input.id && s.name.toLowerCase() === input.name.toLowerCase());
    if (clash) return { ok: false, error: `There's already a "${clash.name}"${clash.archived ? " (archived; restore it instead)" : ""}.` };

    if (input.id) {
      const existing = await db.query.categories.findFirst({ where: eq(c.id, input.id) });
      if (!existing) return { ok: false, error: "That category no longer exists." };
      const color = existing.parentId ? existing.color : (input.color ?? existing.color);
      await db.transaction(async (tx) => {
        await tx.update(c).set({ name: input.name, icon: input.icon, color, taxType: input.taxType }).where(eq(c.id, existing.id));
        // Subcategories wear their parent's color.
        if (!existing.parentId && color !== existing.color) await tx.update(c).set({ color }).where(eq(c.parentId, existing.id));
      });
    } else {
      const [{ top } = { top: 0 }] = await db
        .select({ top: max(c.sortOrder) })
        .from(c)
        .where(siblingsOf);
      await db.insert(c).values({
        name: input.name,
        slug: await uniqueSlug(parent ? `${parent.slug}-${slugify(input.name)}` : slugify(input.name)),
        icon: input.icon,
        color: parent ? parent.color : (input.color ?? CATEGORY_COLORS[0]!),
        parentId,
        taxType: input.taxType,
        sortOrder: (top ?? 0) + 1,
      });
    }
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Archived categories leave the filing choices; receipts already in them keep them. */
export async function setCategoryArchived(id: string, archived: boolean): Promise<ActionResult> {
  try {
    await assertUser("admin");
    z.string().uuid().parse(id);
    const cat = await db.query.categories.findFirst({ where: eq(c.id, id) });
    if (!cat) return { ok: false, error: "That category no longer exists." };
    if (!archived && cat.parentId) {
      const parent = await db.query.categories.findFirst({ where: eq(c.id, cat.parentId) });
      if (parent?.archived) return { ok: false, error: `Restore "${parent.name}" first.` };
    }
    await db.transaction(async (tx) => {
      await tx.update(c).set({ archived }).where(eq(c.id, id));
      // A parent takes its subcategories with it, both ways.
      if (!cat.parentId) await tx.update(c).set({ archived }).where(eq(c.parentId, id));
    });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
