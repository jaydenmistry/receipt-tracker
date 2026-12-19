import { createHmac, randomInt } from "node:crypto";
import { and, count, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";

/**
 * Codes an admin reads out to sign someone's phone in.
 *
 * The site is on the public internet, so eight digits only hold up with the
 * limits around them: a code lives for 15 minutes, works once, and is
 * cancelled after ten wrong guesses by anyone. At best that's a one in ten
 * million chance per code. They never open an admin's account.
 */
export const CODE_MINUTES = 15;
export const TRIES_PER_ADDRESS = 5;
export const TRIES_PER_CODE = 10;

const p = schema.phoneCodes;
const t = schema.phoneCodeTries;
const live = () => and(isNull(p.usedAt), isNull(p.cancelledAt), gt(p.expiresAt, new Date()));

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** One at a time, everywhere: guesses sent all at once can't slip past the counting. */
const lock = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('phone-codes'))`);

const hashCode = (code: string) => createHmac("sha256", env.authSecret).update(`phone-code:${code}`).digest("hex");

/** Makes a code for someone, cancelling the one they had. The caller has checked that an admin is asking. */
export async function createPhoneCode(input: { userId: string; createdById: string }): Promise<{ id: string; code: string; expiresAt: Date } | null> {
  return db.transaction(async (tx) => {
    await lock(tx);
    const [who] = await tx.select({ role: schema.user.role, disabled: schema.user.disabled }).from(schema.user).where(eq(schema.user.id, input.userId));
    if (!who || who.disabled || who.role === "admin") return null;
    await tx.update(p).set({ cancelledAt: new Date(), cancelledFor: "replaced" }).where(and(eq(p.userId, input.userId), live()));
    const taken = new Set((await tx.select({ hash: p.codeHash }).from(p).where(live())).map((x) => x.hash));
    let code: string;
    do code = String(randomInt(100_000_000)).padStart(8, "0");
    while (taken.has(hashCode(code)));
    const expiresAt = new Date(Date.now() + CODE_MINUTES * 60_000);
    const [row] = await tx.insert(p).values({ userId: input.userId, createdById: input.createdById, codeHash: hashCode(code), expiresAt }).returning({ id: p.id });
    return { id: row!.id, code, expiresAt };
  });
}

export type Redeemed = { ok: true; userId: string } | { ok: false; reason: "wrong" | "wait"; /** Live codes were just cancelled because of too many guesses. */ cancelled: number };

/** Uses a code up. `address` is where the try came from. */
export async function redeemPhoneCode(raw: string, address: string, device: string): Promise<Redeemed> {
  const code = raw.replace(/\D/g, "");
  return db.transaction(async (tx): Promise<Redeemed> => {
    await lock(tx);
    const since = new Date(Date.now() - CODE_MINUTES * 60_000);
    const [tried] = await tx
      .select({ n: count() })
      .from(t)
      .where(and(eq(t.address, address), gt(t.createdAt, since)));
    if ((tried?.n ?? 0) >= TRIES_PER_ADDRESS) return { ok: false, reason: "wait", cancelled: 0 };

    if (code.length === 8) {
      const [hit] = await tx
        .select({ id: p.id, userId: p.userId })
        .from(p)
        .innerJoin(schema.user, eq(schema.user.id, p.userId))
        // Checked again here: they may have become an admin, or been disabled, since.
        .where(and(eq(p.codeHash, hashCode(code)), live(), eq(schema.user.disabled, false), sql`${schema.user.role} <> 'admin'`))
        .limit(1);
      if (hit) {
        await tx.update(p).set({ usedAt: new Date(), usedOn: device }).where(eq(p.id, hit.id));
        await tx.delete(t).where(eq(t.address, address));
        return { ok: true, userId: hit.userId };
      }
    }

    await tx.insert(t).values({ address });
    await tx.delete(t).where(lt(t.createdAt, new Date(Date.now() - 86_400_000)));
    await tx.update(p).set({ wrongTries: sql`${p.wrongTries} + 1` }).where(live());
    const cancelled = await tx
      .update(p)
      .set({ cancelledAt: new Date(), cancelledFor: "guesses" })
      .where(and(live(), sql`${p.wrongTries} >= ${TRIES_PER_CODE}`))
      .returning({ id: p.id });
    return { ok: false, reason: "wrong", cancelled: cancelled.length };
  });
}

/** For the System page: the last few codes, and how many wrong ones were typed today. */
export async function phoneCodeLog() {
  const by = sql<string | null>`(select u.name from "user" u where u.id = ${p.createdById})`;
  const [codes, [wrong]] = await Promise.all([
    db
      .select({ id: p.id, name: schema.user.name, by, createdAt: p.createdAt, expiresAt: p.expiresAt, usedAt: p.usedAt, usedOn: p.usedOn, cancelledAt: p.cancelledAt, cancelledFor: p.cancelledFor })
      .from(p)
      .innerJoin(schema.user, eq(schema.user.id, p.userId))
      .orderBy(desc(p.createdAt))
      .limit(8),
    db.select({ n: count() }).from(t).where(gt(t.createdAt, new Date(Date.now() - 86_400_000))),
  ]);
  const week = Date.now() - 7 * 86_400_000;
  return { codes, wrongToday: wrong?.n ?? 0, guessed: codes.some((c) => c.cancelledFor === "guesses" && c.createdAt.getTime() > week) };
}
