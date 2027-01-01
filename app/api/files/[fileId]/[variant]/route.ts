import { and, eq } from "drizzle-orm";
import { Readable } from "node:stream";
import { handle, jsonError } from "@/lib/api";
import { db, schema } from "@/lib/db";
import { canSee, KEPT_DAYS, sharedWith } from "@/lib/receipts/access";
import { seenBy } from "@/lib/send-backs";
import { fileSize, streamFile } from "@/lib/storage";
import { assertUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A receipt's file. Null: there's none, or it isn't theirs to see. */
async function ofReceipt(fileId: string, variant: string, userId: string) {
  const [hit] = await db
    .select({ file: schema.receiptFiles, receipt: schema.receipts, sharedWith })
    .from(schema.receiptFiles)
    .innerJoin(schema.receipts, eq(schema.receipts.id, schema.receiptFiles.receiptId))
    .where(eq(schema.receiptFiles.id, fileId))
    .limit(1);
  if (!hit) return null;
  const { deletedAt } = hit.receipt;
  // Recently deleted still shows the small picture.
  const lately = variant === "thumb" && deletedAt !== null && Date.now() - deletedAt.getTime() < KEPT_DAYS * 86_400_000;
  return canSee({ ...hit.receipt, deletedAt: lately ? null : deletedAt, sharedWith: hit.sharedWith }, userId) ? { file: hit.file, name: `receipt-${hit.file.receiptId.slice(0, 8)}` } : null;
}

/** A return's slip, or the receipt for dropping it off (lib/send-backs). */
async function ofReturn(fileId: string, userId: string) {
  const f = schema.sendBackFiles;
  const [hit] = await db
    .select({ file: f })
    .from(f)
    .innerJoin(schema.sendBacks, eq(schema.sendBacks.id, f.sendBackId))
    .where(and(eq(f.id, fileId), seenBy(userId)))
    .limit(1);
  return hit ? { file: hit.file, name: `return-${hit.file.sendBackId.slice(0, 8)}` } : null;
}

/** Photos and PDFs, only for people allowed to see what they're of. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ fileId: string; variant: string }> }) => {
  const user = await assertUser("viewer");
  const { fileId, variant } = await ctx.params;
  if (!UUID.test(fileId) || !["display", "thumb", "original"].includes(variant)) return jsonError(404, "Not found");

  const hit = (await ofReceipt(fileId, variant, user.id)) ?? (await ofReturn(fileId, user.id));
  // 404 (not 403) so private ones don't reveal that they exist.
  if (!hit) return jsonError(404, "Not found");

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
      "content-disposition": `${variant === "original" ? "attachment" : "inline"}; filename="${hit.name}-p${file.pageNo}.${ext}"`,
      "x-content-type-options": "nosniff",
    },
  });
});
