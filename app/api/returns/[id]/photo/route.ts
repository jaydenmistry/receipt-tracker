import { handle, jsonError, sameOrigin } from "@/lib/api";
import { env } from "@/lib/env";
import { IngestError } from "@/lib/receipts/ingest";
import { addPhotos } from "@/lib/send-backs";
import { assertUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** One more photo for a return. form fields: photo, kind (slip | drop_off). */
export const POST = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (!sameOrigin(request)) return jsonError(403, "Cross-site request refused.");
  const user = await assertUser("member");
  const { id } = await ctx.params;
  const form = await request.formData().catch(() => null);
  const photo = form?.get("photo");
  if (!(photo instanceof File) || photo.size === 0) return jsonError(400, "Take a photo first.");
  if (photo.size > env.maxUploadBytes) return jsonError(413, `That photo is larger than ${Math.round(env.maxUploadBytes / 1_048_576)} MB.`);
  try {
    const ok = await addPhotos(user.id, id, form!.get("kind") === "slip" ? "slip" : "drop_off", [{ data: Buffer.from(await photo.arrayBuffer()), name: photo.name }]);
    return ok ? Response.json({ ok: true }, { headers: { "cache-control": "no-store" } }) : jsonError(404, "That return isn’t here any more.");
  } catch (err) {
    if (err instanceof IngestError) return jsonError(err.status, err.message);
    throw err;
  }
});
