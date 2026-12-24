import "server-only";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Receipt } from "@/lib/db/schema";
import { EXT, MIME, processImage, sha256, sniff } from "@/lib/images";
import { enqueue } from "@/lib/jobs";
import { type IncomingFile, IngestError } from "@/lib/receipts/ingest";
import { putFile } from "@/lib/storage";

/**
 * A better photo of a receipt that's already here. It takes the place of one
 * page, and Claude reads the receipt afresh. Who it's for, notes and everything
 * else people said stay. The old photo is kept, out of sight.
 */
export async function retakePage(receipt: Receipt, userId: string, file: IncomingFile, fileId?: string): Promise<void> {
  if (receipt.status === "processing") throw new IngestError("Claude is still reading this one. Try again in a moment.", 409);
  const type = sniff(file.data);
  if (!type || type === "pdf") throw new IngestError("That isn't a photo.", 415);
  const f = schema.receiptFiles;
  const pages = await db.select().from(f).where(and(eq(f.receiptId, receipt.id), eq(f.kind, "page"))).orderBy(asc(f.pageNo));
  const page = fileId ? pages.find((p) => p.id === fileId) : pages.length === 1 ? pages[0] : undefined;
  if (!page || page.originalKey === page.displayKey) throw new IngestError("This page can't be photographed again.", 409);

  const img = await processImage(file.data, type).catch(() => {
    throw new IngestError("That photo couldn't be opened. Is it a damaged file?", 422);
  });
  // Next to the old one, under a name of its own: a stored file never changes.
  const base = `${path.posix.dirname(page.originalKey)}/p${page.pageNo}-${randomUUID().slice(0, 8)}`;
  const [originalKey, displayKey, thumbKey] = [`${base}-original.${EXT[type]}`, `${base}.jpg`, `${base}-thumb.jpg`];
  const sha = sha256(file.data);
  await putFile(originalKey, file.data);
  await putFile(displayKey, img.display);
  await putFile(thumbKey, img.thumb);

  const first = page.id === pages[0]!.id;
  await db.transaction(async (tx) => {
    await tx.update(f).set({ kind: "replaced" }).where(eq(f.id, page.id));
    await tx.insert(f).values({ receiptId: receipt.id, kind: "page", pageNo: page.pageNo, originalKey, displayKey, thumbKey, mime: MIME[type], bytes: file.data.length, width: img.width, height: img.height, sha256: sha });
    await tx
      .update(schema.receipts)
      // As if it was never read, so nothing from the old photo is held on to.
      .set({ status: "processing", extractionSource: null, ocrText: null, reviewReasons: [], lastError: null, reviewedAt: null, reviewedById: null, duplicateOfId: null, updatedAt: new Date(), ...(first ? { phash: img.dhash, sha256: sha } : {}) })
      .where(eq(schema.receipts.id, receipt.id));
    await tx.insert(schema.receiptEvents).values({ receiptId: receipt.id, userId, type: "retaken", data: { page: page.pageNo } });
  });
  // They have the paper in their hand: ahead of what's waiting.
  await enqueue("extract", { receiptId: receipt.id, force: true }, { dedupeKey: `extract:${receipt.id}`, maxAttempts: 4, runAt: new Date(0) });
}
