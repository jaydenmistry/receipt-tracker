import "server-only";
import { and, eq, isNull, or, type SQL } from "drizzle-orm";
import { schema } from "@/lib/db";
import type { Receipt } from "@/lib/db/schema";

const r = schema.receipts;

/**
 * Who can see a receipt: household receipts are visible to everyone signed
 * in; private ones only to their owner and the person who uploaded them.
 * Every receipt query goes through this.
 */
export function visibleTo(userId: string): SQL {
  return and(isNull(r.deletedAt), or(eq(r.visibility, "household"), eq(r.ownerId, userId), eq(r.uploadedById, userId)))!;
}

export function canSee(receipt: Pick<Receipt, "visibility" | "ownerId" | "uploadedById" | "deletedAt">, userId: string): boolean {
  if (receipt.deletedAt) return false;
  return receipt.visibility === "household" || receipt.ownerId === userId || receipt.uploadedById === userId;
}

/** Members can edit what they can see; viewers can't edit anything. */
export function canEdit(
  receipt: Pick<Receipt, "visibility" | "ownerId" | "uploadedById" | "deletedAt">,
  user: { id: string; role: string },
): boolean {
  return user.role !== "viewer" && canSee(receipt, user.id);
}
