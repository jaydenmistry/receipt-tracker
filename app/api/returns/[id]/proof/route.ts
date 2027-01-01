import { and, asc, eq, isNotNull } from "drizzle-orm";
import { handle, jsonError } from "@/lib/api";
import { db, schema } from "@/lib/db";
import { todayIso } from "@/lib/receipts/extract";
import { getReturn } from "@/lib/send-backs";
import { buildProofPdf, proofFile } from "@/lib/send-backs/proof";
import { assertUser } from "@/lib/session";
import { getFile } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** A return's proof as a PDF: its numbers, its days, and every photo. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await assertUser("viewer");
  const x = await getReturn(user.id, (await ctx.params).id);
  if (!x) return jsonError(404, "Not found");
  const f = schema.sendBackFiles;
  const files = await db
    .select({ kind: f.kind, key: f.displayKey })
    .from(f)
    .where(and(eq(f.sendBackId, x.id), isNotNull(f.displayKey)))
    .orderBy(asc(f.createdAt), asc(f.pageNo));
  // The slip first, whichever was added first.
  const photos = await Promise.all((["slip", "drop_off"] as const).flatMap((kind) => files.filter((y) => y.kind === kind).map(async (y) => ({ kind, jpeg: await getFile(y.key!) }))));
  const pdf = await buildProofPdf({ ...x, photos }, todayIso());
  return new Response(new Uint8Array(pdf), {
    headers: { "content-type": "application/pdf", "content-length": String(pdf.length), "content-disposition": `attachment; filename="${proofFile(x)}"`, "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
});
