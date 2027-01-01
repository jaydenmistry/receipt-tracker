"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { getAccount, rematch, whileNotMatching } from "@/lib/bank";
import { db, schema } from "@/lib/db";
import { bringInAll } from "@/lib/plaid/accounts";
import { syncSoon } from "@/lib/plaid/sync";
import { cardsChanged } from "@/lib/receipts/changed";
import { assertUser, AuthError } from "@/lib/session";

export type ActionResult = { ok: true } | { ok: false; error: string };

const a = schema.bankAccounts;
const uuid = z.string().uuid();

const Save = z.object({
  id: uuid.optional(),
  kind: z.enum(["card", "checking"]),
  name: z.string().trim().min(1).max(60),
  last4s: z.array(z.string().regex(/^\d{4}$/)).max(12),
  holderId: z.string().max(100).nullable(),
  /** Checking accounts only; cards are always shared. */
  shared: z.boolean(),
});
export type AccountInput = z.infer<typeof Save>;

function fail(err: unknown): ActionResult {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  if (err instanceof z.ZodError) return { ok: false, error: "Check the name and numbers." };
  console.error(err);
  return { ok: false, error: "Couldn't save. Try again." };
}

export async function saveAccount(raw: AccountInput): Promise<ActionResult> {
  try {
    const user = await assertUser("member");
    const v = Save.parse(raw);
    const was = v.id ? await getAccount(user.id, v.id) : null;
    if (v.id && !was) throw new AuthError(403, "You can't change this account.");
    const holder = v.holderId ? await db.query.user.findFirst({ where: eq(schema.user.id, v.holderId) }) : null;
    if (v.holderId && !holder) return { ok: false, error: "Unknown person." };
    // What it is doesn't change later: a checking account can't turn into a card everyone sees.
    const kind = was?.kind ?? v.kind;
    const mine = !was || was.addedById === user.id;
    const visibility = was?.onlyRefunds ? "private" : kind === "card" ? "household" : mine ? (v.shared ? "household" : "private") : was!.visibility;
    const last4s = [...new Set(v.last4s)];
    const values = { name: v.name, last4s, holderId: holder?.id ?? null, visibility };
    await db.transaction(async (tx) => {
      const id = was ? was.id : (await tx.insert(a).values({ kind, addedById: user.id, ...values }).returning({ id: a.id }))[0]!.id;
      if (was) await tx.update(a).set(values).where(eq(a.id, id));
      // A number belongs to one card: claiming it here takes it off the other shared one.
      for (const other of await tx.select().from(a).where(and(ne(a.id, id), eq(a.visibility, "household")))) {
        const left = other.last4s.filter((n) => !last4s.includes(n));
        if (visibility === "household" && left.length !== other.last4s.length) await tx.update(a).set({ last4s: left }).where(eq(a.id, other.id));
      }
    });
    await cardsChanged();
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** One that only noticed refunds: from now on with all its charges. */
export async function bringIn(id: string): Promise<ActionResult> {
  try {
    const user = await assertUser("member");
    const connectionId = await bringInAll(user.id, uuid.parse(id));
    if (!connectionId) return { ok: false, error: "That card isn’t connected any more." };
    await syncSoon(connectionId);
    await cardsChanged();
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Removes an account with all its charges. Receipts stay. */
export async function removeAccount(id: string): Promise<ActionResult> {
  try {
    const user = await assertUser("member");
    const account = await getAccount(user.id, uuid.parse(id));
    if (!account) throw new AuthError(403, "You can't remove this account.");
    await whileNotMatching(async (tx) => {
      const [gone] = await tx.delete(a).where(eq(a.id, account.id)).returning({ connectionId: a.connectionId, feedId: a.feedId });
      // Or the next look at the bank would bring it right back.
      const k = schema.bankConnections;
      if (gone?.connectionId && gone.feedId) await tx.update(k).set({ leftOut: sql`array_append(${k.leftOut}, ${gone.feedId})` }).where(eq(k.id, gone.connectionId));
    });
    await rematch();
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
