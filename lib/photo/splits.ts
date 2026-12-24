import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull, lt, ne, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { PhotoSplit, PhotoSplitOptions, Receipt } from "@/lib/db/schema";
import { EXT, pixelsToJpeg, processImage, sha256, sniff, uprightPixels } from "@/lib/images";
import { enqueue } from "@/lib/jobs";
import { type IncomingFile, IngestError, ingestReceipt } from "@/lib/receipts/ingest";
import { contactWho, userWho } from "@/lib/split/shares";
import { getFile, putFile, removeDir } from "@/lib/storage";
import { cut, type Quad } from "./quad";

/**
 * One photo of several receipts: Claude finds them, the person who took it
 * checks the outlines, and each is cut out of the full-size photo and filed as
 * if it had been photographed by itself.
 */

const s = schema.photoSplits;
const dirOf = (id: string) => `splits/${id}`;

export async function startSplit(input: { file: IncomingFile; userId: string; options: PhotoSplitOptions; fromReceiptId?: string }): Promise<{ id: string }> {
  const type = sniff(input.file.data);
  if (!type || type === "pdf") throw new IngestError(`${input.file.name ?? "That file"} isn't a photo, so it can't be split up.`, 415);
  const sha = sha256(input.file.data);
  // Sent twice, or still waiting from before: carry on with that one, with what was chosen this time.
  const [waiting] = await db.update(s).set({ options: input.options, fromReceiptId: input.fromReceiptId }).where(and(eq(s.userId, input.userId), eq(s.sha256, sha), ne(s.status, "done"))).returning({ id: s.id, found: s.found, problem: s.problem });
  if (waiting) {
    // Nothing came of it last time, so sending it again means trying again.
    if (waiting.problem && waiting.found.length === 0) await lookAgain(input.userId, waiting.id);
    return { id: waiting.id };
  }

  const damaged = () => {
    throw new IngestError(`${input.file.name ?? "That photo"} couldn't be opened. Is it a damaged file?`, 422);
  };
  const img = await processImage(input.file.data, type).catch(damaged);
  const id = randomUUID();
  const originalKey = `${dirOf(id)}/original.${EXT[type]}`;
  const displayKey = `${dirOf(id)}/photo.jpg`;
  try {
    await putFile(originalKey, input.file.data);
    await putFile(displayKey, img.display);
    await db.insert(s).values({ id, userId: input.userId, originalKey, displayKey, width: img.width, height: img.height, sha256: sha, options: input.options, fromReceiptId: input.fromReceiptId });
  } catch (err) {
    await removeDir(dirOf(id)).catch(() => {});
    throw err;
  }
  await queueFind(id);
  return { id };
}

/** Somebody is watching this one: ahead of receipts waiting to be read. */
const queueFind = (id: string) => enqueue("find", { splitId: id }, { maxAttempts: 2, runAt: new Date(0) });

/** Has Claude look at a photo once more, when nothing in it has been outlined. */
export async function lookAgain(userId: string, id: string): Promise<void> {
  const again = await db.update(s).set({ status: "finding", found: [], problem: null }).where(and(eq(s.id, id), eq(s.userId, userId), eq(s.status, "ready"))).returning({ id: s.id });
  if (again.length) await queueFind(id);
}

/** Several receipts that were filed as one: starts over from its photo, for the same people. */
export async function splitReceiptPhoto(userId: string, receipt: Receipt): Promise<{ id: string } | null> {
  const f = schema.receiptFiles;
  const files = await db.select().from(f).where(eq(f.receiptId, receipt.id));
  if (files.length !== 1 || files[0]!.kind !== "page") return null;
  const sh = schema.receiptShares;
  const shares = receipt.paidById ? await db.select({ userId: sh.userId, contactId: sh.contactId }).from(sh).where(eq(sh.receiptId, receipt.id)) : [];
  const forWho = shares.length ? shares.map((x) => (x.userId ? userWho(x.userId) : contactWho(x.contactId!))) : receipt.ownerId ? [userWho(receipt.ownerId)] : [];
  return startSplit({
    file: { data: await getFile(files[0]!.originalKey), name: "The photo" },
    userId,
    fromReceiptId: receipt.id,
    options: {
      source: receipt.source === "camera" ? "camera" : "upload",
      visibility: receipt.visibility === "private" ? "private" : "household",
      note: receipt.notes,
      bought: receipt.paidById && forWho.length ? { paidById: receipt.paidById, forWho } : undefined,
    },
  });
}

/** Only ever the person's own: it hasn't been filed, so nobody else has a say in it. */
export async function getSplit(userId: string, id: string): Promise<PhotoSplit | null> {
  const [row] = await db.select().from(s).where(and(eq(s.id, id), eq(s.userId, userId)));
  return row ?? null;
}

export async function openSplits(userId: string): Promise<{ id: string; finding: boolean; receipts: number }[]> {
  const rows = await db.select({ id: s.id, status: s.status, found: s.found }).from(s).where(and(eq(s.userId, userId), ne(s.status, "done"))).orderBy(desc(s.createdAt)).limit(20);
  return rows.map((r) => ({ id: r.id, finding: r.status === "finding", receipts: r.found.length }));
}

/** Cuts and files every outline. Safe to repeat: the same cut twice is the same file, which is only filed once. */
export async function fileSplit(userId: string, id: string, quads: readonly Quad[]): Promise<{ ids: string[]; failed: number } | null> {
  // Once at a time, unless the server was restarted in the middle of it.
  const free = or(eq(s.status, "ready"), and(eq(s.status, "filing"), lt(s.filedAt, new Date(Date.now() - 5 * 60_000))));
  const [split] = await db.update(s).set({ status: "filing", filedAt: new Date() }).where(and(eq(s.id, id), eq(s.userId, userId), free)).returning();
  if (!split) return null;
  try {
    const original = await getFile(split.originalKey);
    const photo = await uprightPixels(original, sniff(original)!);
    const { source, visibility, note, bought } = split.options;
    const ids: string[] = [];
    let failed = 0;
    for (const [i, q] of quads.entries()) {
      try {
        const data = await pixelsToJpeg(cut(photo, q), photo.channels);
        ids.push((await ingestReceipt({ files: [{ data, name: `Receipt ${i + 1}` }], uploadedById: userId, bought, visibility, source, note, cutOut: true })).id);
      } catch (err) {
        console.error(err);
        failed += 1;
      }
    }
    if (ids.length === 0) throw new Error("no receipt could be cut out");
    await db.transaction(async (tx) => {
      await tx.update(s).set({ status: "done", found: [...quads], receiptIds: ids }).where(eq(s.id, id));
      const r = schema.receipts;
      const old = split.fromReceiptId ? await tx.update(r).set({ deletedAt: new Date(), updatedAt: new Date() }).where(and(eq(r.id, split.fromReceiptId), isNull(r.deletedAt))).returning({ id: r.id }) : [];
      if (old.length) await tx.insert(schema.receiptEvents).values({ receiptId: old[0]!.id, userId, type: "deleted", data: { cutInto: ids } });
    });
    return { ids, failed };
  } catch (err) {
    await db.update(s).set({ status: "ready", found: [...quads] }).where(eq(s.id, id));
    throw err;
  }
}

export async function discardSplit(userId: string, id: string): Promise<boolean> {
  const gone = await db.delete(s).where(and(eq(s.id, id), eq(s.userId, userId), ne(s.status, "filing"), ne(s.status, "done"))).returning({ id: s.id });
  if (gone.length) await removeDir(dirOf(id));
  return gone.length > 0;
}

/** Whole photos are kept a month after their receipts were filed. Ones still waiting are never dropped. */
export async function pruneSplits(days: number): Promise<void> {
  const old = await db.delete(s).where(and(eq(s.status, "done"), lt(s.filedAt, new Date(Date.now() - days * 86_400_000)))).returning({ id: s.id });
  for (const { id } of old) await removeDir(dirOf(id)).catch(() => {});
}
