import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { EXT, MIME, pdfText, pdfToImages, processImage, sha256, sniff, type SniffedType } from "@/lib/images";
import { enqueue } from "@/lib/jobs";
import { type Bought, saveSplit, startsFor } from "@/lib/split";
import { putFile, receiptDir, removeDir } from "@/lib/storage";

export type ReceiptSource = "camera" | "upload" | "share" | "email" | "manual";

export interface IncomingFile {
  data: Buffer;
  name?: string | null;
}

export class IngestError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const IMAGE_TYPES: SniffedType[] = ["jpeg", "png", "webp", "gif", "heic", "avif", "tiff"];
const MAX_PAGES = 10;

/**
 * Store one receipt (one or more pages, or a PDF) and queue it for reading.
 * The file type comes from the bytes, never the name or the client's MIME.
 * An exact re-upload of a file we already have returns the existing receipt.
 */
export async function ingestReceipt(input: {
  files: IncomingFile[];
  uploadedById: string | null;
  ownerId?: string | null;
  visibility?: "household" | "private";
  /** Who it's for and who paid, if someone said. Otherwise it's for the uploader, or for them and the people they pay together with. */
  bought?: Bought;
  source: ReceiptSource;
  note?: string | null;
  emailMessageId?: string | null;
  extraText?: string | null;
  /** Cut out of a photo of several, so there's only one in it. */
  cutOut?: boolean;
}): Promise<{ id: string; duplicate: boolean }> {
  if (input.files.length === 0) throw new IngestError("No file.");
  if (input.files.length > MAX_PAGES) throw new IngestError(`At most ${MAX_PAGES} pages per receipt.`);

  const typed = input.files.map((f) => {
    const type = sniff(f.data);
    if (!type) throw new IngestError(`${f.name ?? "A file"} isn't a supported image or PDF.`, 415);
    return { ...f, type, sha: sha256(f.data) };
  });
  if (typed.some((f) => f.type === "pdf") && typed.length > 1) {
    throw new IngestError("Upload a PDF on its own, not mixed with other pages.");
  }

  // Exact duplicate of a file already on file?
  const existing = await db
    .select({ id: schema.receipts.id })
    .from(schema.receiptFiles)
    .innerJoin(schema.receipts, eq(schema.receipts.id, schema.receiptFiles.receiptId))
    .where(and(inArray(schema.receiptFiles.sha256, typed.map((t) => t.sha)), isNull(schema.receipts.deletedAt)))
    .limit(1);
  if (existing[0]) return { id: existing[0].id, duplicate: true };

  const id = randomUUID();
  const dir = receiptDir(id);
  const fileRows: (typeof schema.receiptFiles.$inferInsert)[] = [];
  let phash: string | null = null;
  let text: string | null = input.extraText ?? null;

  try {
    if (typed[0]!.type === "pdf") {
      const pdf = typed[0]!;
      const originalKey = `${dir}/original.pdf`;
      await putFile(originalKey, pdf.data);
      fileRows.push({ receiptId: id, kind: "pdf", pageNo: 0, originalKey, mime: MIME.pdf, bytes: pdf.data.length, sha256: pdf.sha });
      const pages = await pdfToImages(pdf.data, 5);
      if (pages.length === 0) throw new IngestError("Couldn't read any pages from that PDF.", 422);
      const layer = (await pdfText(pdf.data).catch(() => "")).trim();
      if (layer) text = [text, layer].filter(Boolean).join("\n\n");
      for (const [i, png] of pages.entries()) {
        const img = await processImage(png, "png");
        if (i === 0) phash = img.dhash;
        const displayKey = `${dir}/p${i + 1}.jpg`;
        const thumbKey = `${dir}/p${i + 1}-thumb.jpg`;
        await putFile(displayKey, img.display);
        await putFile(thumbKey, img.thumb);
        fileRows.push({
          receiptId: id,
          kind: "page",
          pageNo: i + 1,
          originalKey: displayKey,
          displayKey,
          thumbKey,
          mime: "image/jpeg",
          bytes: img.display.length,
          width: img.width,
          height: img.height,
          sha256: sha256(img.display),
        });
      }
    } else {
      for (const [i, f] of typed.entries()) {
        if (!IMAGE_TYPES.includes(f.type)) throw new IngestError("Unsupported file type.", 415);
        const img = await processImage(f.data, f.type).catch(() => {
          throw new IngestError(`${f.name ?? "A photo"} couldn't be opened. Is it a damaged file?`, 422);
        });
        if (i === 0) phash = img.dhash;
        // The original is kept as uploaded (it may carry EXIF) but is only ever
        // served to signed-in household members, never sent to Claude.
        const originalKey = `${dir}/p${i + 1}-original.${EXT[f.type]}`;
        const displayKey = `${dir}/p${i + 1}.jpg`;
        const thumbKey = `${dir}/p${i + 1}-thumb.jpg`;
        await putFile(originalKey, f.data);
        await putFile(displayKey, img.display);
        await putFile(thumbKey, img.thumb);
        fileRows.push({
          receiptId: id,
          kind: "page",
          pageNo: i + 1,
          originalKey,
          displayKey,
          thumbKey,
          mime: MIME[f.type],
          bytes: f.data.length,
          width: img.width,
          height: img.height,
          sha256: f.sha,
        });
      }
    }

    // Something private is only theirs until they say otherwise.
    const bought = input.bought ?? (input.uploadedById && input.visibility !== "private" ? await startsFor(input.uploadedById) : undefined);
    await db.transaction(async (tx) => {
      await tx.insert(schema.receipts).values({
        id,
        status: "processing",
        source: input.source,
        uploadedById: input.uploadedById,
        ownerId: input.ownerId ?? input.uploadedById,
        visibility: input.visibility ?? "household",
        notes: input.note?.trim() || null,
        phash,
        sha256: typed[0]!.sha,
        emailMessageId: input.emailMessageId ?? null,
        ocrText: text ? `[document text]\n${text.slice(0, 20_000)}` : null,
        searchText: input.note?.trim() ?? "",
      });
      if (bought) await saveSplit(tx, id, { paidById: bought.paidById, mode: "even", people: bought.forWho.map((who) => ({ who, cents: null })), lines: [] }, { addedById: input.uploadedById, assumed: bought.assumed });
      await tx.insert(schema.receiptFiles).values(fileRows);
      await tx.insert(schema.receiptEvents).values({
        receiptId: id,
        userId: input.uploadedById,
        type: "created",
        data: { source: input.source, ...(input.cutOut ? { cutOut: true } : {}), pages: fileRows.filter((f) => f.kind === "page").length },
      });
    });
  } catch (err) {
    await removeDir(dir).catch(() => {});
    throw err;
  }

  await enqueue("extract", { receiptId: id }, { dedupeKey: `extract:${id}`, maxAttempts: 4 });
  return { id, duplicate: false };
}
