import { eq } from "drizzle-orm";
import { Readable } from "node:stream";
import { handle, jsonError } from "@/lib/api";
import { db, schema } from "@/lib/db";
import { canSee, KEPT_DAYS, sharedWith } from "@/lib/receipts/access";
import { fileSize, streamFile } from "@/lib/storage";
import { assertUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Receipt images and PDFs, only for people allowed to see the receipt. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ fileId: string; variant: string }> }) => {
  const user = await assertUser("viewer");
  const { fileId, variant } = await ctx.params;
  if (!UUID.test(fileId) || !["display", "thumb", "original"].includes(variant)) return jsonError(404, "Not found");

  const row = await db
    .select({ file: schema.receiptFiles, receipt: schema.receipts, sharedWith })
    .from(schema.receiptFiles)
    .innerJoin(schema.receipts, eq(schema.receipts.id, schema.receiptFiles.receiptId))
    .where(eq(schema.receiptFiles.id, fileId))
    .limit(1);
  const hit = row[0];
  const deletedAt = hit?.receipt.deletedAt ?? null;
  // Recently deleted still shows the small picture.
  const lately = variant === "thumb" && deletedAt !== null && Date.now() - deletedAt.getTime() < KEPT_DAYS * 86_400_000;
  // 404 (not 403) so private receipts don't reveal that they exist.
  if (!hit || !canSee({ ...hit.receipt, deletedAt: lately ? null : deletedAt, sharedWith: hit.sharedWith }, user.id)) return jsonError(404, "Not found");

  const { file } = hit;
  const key = variant === "thumb" ? file.thumbKey : variant === "display" ? file.displayKey : file.originalKey;
  if (!key) return jsonError(404, "Not found");
  const size = await fileSize(key);
  if (size === null) return jsonError(404, "Not found");

  const mime = variant === "original" ? file.mime : "image/jpeg";
  const ext = mime === "application/pdf" ? "pdf" : mime.split("/")[1] ?? "bin";
  const body = Readable.toWeb(streamFile(key)) as ReadableStream;
  return new Response(body, {
    headers: {
      "content-type": mime,
      "content-length": String(size),
      // Keys never change once written, so the browser may keep them; "private" keeps shared caches out.
      "cache-control": "private, max-age=31536000, immutable",
      "content-disposition": `${variant === "original" ? "attachment" : "inline"}; filename="receipt-${file.receiptId.slice(0, 8)}-p${file.pageNo}.${ext}"`,
      "x-content-type-options": "nosniff",
    },
  });
});
