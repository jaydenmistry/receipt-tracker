import { handle, jsonError, sameOrigin } from "@/lib/api";
import { env } from "@/lib/env";
import { canEdit, findReceipt } from "@/lib/receipts/access";
import { IngestError } from "@/lib/receipts/ingest";
import { retakePage } from "@/lib/receipts/retake";
import { assertUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/;

/** A new photo for a receipt that didn't come out well. form fields: photo, page (a file id, when there are several). */
export const POST = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (!sameOrigin(request)) return jsonError(403, "Cross-site request refused.");
  const user = await assertUser("member");
  const { id } = await ctx.params;
  const receipt = UUID.test(id) ? await findReceipt(id) : null;
  if (!receipt || !canEdit(receipt, user)) return jsonError(404, "This receipt isn't here any more.");
  const form = await request.formData().catch(() => null);
  const photo = form?.get("photo");
  if (!(photo instanceof File) || photo.size === 0) return jsonError(400, "Take a photo first.");
  if (photo.size > env.maxUploadBytes) return jsonError(413, `That photo is larger than ${Math.round(env.maxUploadBytes / 1_048_576)} MB.`);
  const page = String(form!.get("page") ?? "");
  try {
    await retakePage(receipt, user.id, { data: Buffer.from(await photo.arrayBuffer()), name: photo.name }, UUID.test(page) ? page : undefined);
  } catch (err) {
    if (err instanceof IngestError) return jsonError(err.status, err.message);
    throw err;
  }
  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
});
