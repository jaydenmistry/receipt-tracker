"use server";

import { eq } from "drizzle-orm";
import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/lib/db";
import { assertUser } from "@/lib/session";

/** Seen or skipped: not shown again, on any phone. */
export async function finishTour(): Promise<void> {
  const user = await assertUser();
  await db.update(schema.user).set({ tourSeenAt: new Date() }).where(eq(schema.user.id, user.id));
  refresh();
}

export async function showTourAgain(): Promise<void> {
  const user = await assertUser();
  await db.update(schema.user).set({ tourSeenAt: null }).where(eq(schema.user.id, user.id));
  revalidatePath("/", "layout"); // the tour lives in the layout, which a redirect alone keeps as it was
  redirect("/");
}
