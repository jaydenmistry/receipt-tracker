"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { parseOutlines } from "@/lib/photo/outlines";
import type { Outline } from "@/lib/photo/quad";
import { discardSplit, fileSplit, lookAgain } from "@/lib/photo/splits";
import { assertUser, AuthError } from "@/lib/session";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const Uuid = z.string().uuid();

function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  console.error(err);
  return { ok: false, error: "That didn’t work. Your photo is still here, so try again." };
}

export async function saveSplitPhoto(id: string, raw: Outline[]): Promise<Result<{ ids: string[]; failed: number }>> {
  try {
    const user = await assertUser("member");
    const outlines = parseOutlines(raw);
    if (!Uuid.safeParse(id).success || !outlines) return { ok: false, error: "One of the outlines can’t be cut out. Fix it or remove it." };
    const r = await fileSplit(user.id, id, outlines);
    return r ? { ok: true, ...r } : { ok: false, error: "This photo is already being filed." };
  } catch (err) {
    return fail(err);
  }
}

/** After Claude couldn't look. The page shows whatever state the photo is in by then. */
export async function findAgain(id: string): Promise<Result> {
  try {
    const user = await assertUser("member");
    if (Uuid.safeParse(id).success) await lookAgain(user.id, id);
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Don't wait for Claude. */
export async function outlineMyself(id: string): Promise<void> {
  const user = await assertUser("member");
  if (!Uuid.safeParse(id).success) return;
  const s = schema.photoSplits;
  await db.update(s).set({ status: "ready", problem: "skipped" }).where(and(eq(s.id, id), eq(s.userId, user.id), eq(s.status, "finding")));
  refresh();
}

export async function discardPhoto(id: string): Promise<Result> {
  try {
    const user = await assertUser("member");
    if (!Uuid.safeParse(id).success || !(await discardSplit(user.id, id))) return { ok: false, error: "This photo has already been filed." };
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
