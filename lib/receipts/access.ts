import "server-only";
import { and, eq, gt, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Receipt } from "@/lib/db/schema";
import { userWho } from "@/lib/split/shares";

const r = schema.receipts;

type Seen = Pick<Receipt, "visibility" | "ownerId" | "uploadedById" | "paidById" | "deletedAt"> & {
  /** People with an account it's split with, or who cover a part of it (`sharedWith` below). */
  sharedWith: string[];
};

/** For selects: everyone with an account a receipt is split with, or who covers a part of it. */
export const sharedWith = sql<string[]>`array(select s.user_id from receipt_shares s where s.receipt_id = "receipts"."id" and s.user_id is not null
  union select substr(w, 3) from receipt_shares s, unnest(s.covered_by) w where s.receipt_id = "receipts"."id" and w like 'u:%')`;

/** In a query with receipt_shares as `s`: a part that's this person's, or that they cover. */
const theirPart = (userId: string) => sql`(s.user_id = ${userId} or ${userWho(userId)} = any(s.covered_by))`;

/**
 * Who can see a receipt: household receipts are visible to everyone signed
 * in; private ones only to the people in them: whose it is, who uploaded it,
 * who paid, and whoever it's split with or covers a part of it.
 * Every receipt query goes through this.
 */
export function visibleTo(userId: string): SQL {
  return and(isNull(r.deletedAt), theirsToSee(userId))!;
}

const theirsToSee = (userId: string) => or(eq(r.visibility, "household"), eq(r.ownerId, userId), eq(r.uploadedById, userId), eq(r.paidById, userId), sql`exists (select 1 from receipt_shares s where s.receipt_id = "receipts"."id" and ${theirPart(userId)})`)!;

/** Days a deleted receipt can be brought back. */
export const KEPT_DAYS = 30;

/** Deleted lately, and theirs to bring back. Not a photo that was cut into the receipts in it: those took its place. */
export function deletedFor(userId: string): SQL {
  return and(
    isNotNull(r.deletedAt),
    gt(r.deletedAt, sql`now() - make_interval(days => ${KEPT_DAYS})`),
    theirsToSee(userId),
    sql`not exists (select 1 from receipt_events e where e.receipt_id = "receipts"."id" and e.type = 'deleted' and e.data->'cutInto' is not null)`,
  )!;
}

export function canSee(receipt: Seen, userId: string): boolean {
  if (receipt.deletedAt) return false;
  return receipt.visibility === "household" || receipt.ownerId === userId || receipt.uploadedById === userId || receipt.paidById === userId || receipt.sharedWith.includes(userId);
}

/** Members can edit what they can see; viewers can't edit anything. */
export function canEdit(receipt: Seen, user: { id: string; role: string }): boolean {
  return user.role !== "viewer" && canSee(receipt, user.id);
}

/** One receipt with what `canSee` and `canEdit` need, deleted or not. */
export async function findReceipt(id: string): Promise<(Receipt & { sharedWith: string[] }) | null> {
  const [x] = await db.select({ receipt: r, sharedWith }).from(r).where(eq(r.id, id));
  return x ? { ...x.receipt, sharedWith: x.sharedWith } : null;
}
