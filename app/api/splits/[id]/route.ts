import { Readable } from "node:stream";
import { handle, jsonError, sameOrigin } from "@/lib/api";
import { env } from "@/lib/env";
import { parseOutlines } from "@/lib/photo/outlines";
import { getSplit, retakeOne, retakeShown } from "@/lib/photo/splits";
import { IngestError } from "@/lib/receipts/ingest";
import { assertUser } from "@/lib/session";
import { fileSize, streamFile } from "@/lib/storage";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/;

/** A photo of several receipts that's waiting to be cut up, for whoever took it. `?retake=`: the photo taken of just one of them. */
export const GET = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await assertUser("member");
  const { id } = await ctx.params;
  const retake = new URL(request.url).searchParams.get("retake");
  const split = UUID.test(id) && (retake === null || UUID.test(retake)) ? await getSplit(user.id, id) : null;
  const key = split && (retake ? retakeShown(split.id, retake) : split.displayKey);
  const size = key && (await fileSize(key));
  if (!key || typeof size !== "number") return jsonError(404, "Not found");
  return new Response(Readable.toWeb(streamFile(key)) as ReadableStream, {
    headers: { "content-type": "image/jpeg", "content-length": String(size), "cache-control": "private, max-age=86400, immutable", "x-content-type-options": "nosniff" },
  });
});

/** A photo of just one of the receipts, to use instead of its cut-out. form fields: photo, outlines (as they are on the screen), at (which one). */
export const POST = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (!sameOrigin(request)) return jsonError(403, "Cross-site request refused.");
  const user = await assertUser("member");
  const { id } = await ctx.params;
  const form = await request.formData().catch(() => null);
  const photo = form?.get("photo");
  let outlines = null;
  try {
    outlines = parseOutlines(JSON.parse(String(form?.get("outlines"))));
  } catch {
    // Not JSON: the same as not usable.
  }
  if (!UUID.test(id) || !outlines || !(photo instanceof File) || photo.size === 0) return jsonError(400, "Take a photo first.");
  if (photo.size > env.maxUploadBytes) return jsonError(413, `That photo is larger than ${Math.round(env.maxUploadBytes / 1_048_576)} MB.`);
  try {
    const retake = await retakeOne(user.id, id, { data: Buffer.from(await photo.arrayBuffer()), name: photo.name }, outlines, Number(form!.get("at")));
    return retake ? Response.json({ retake }, { status: 201, headers: { "cache-control": "no-store" } }) : jsonError(409, "These receipts were already saved or thrown away.");
  } catch (err) {
    if (err instanceof IngestError) return jsonError(err.status, err.message);
    throw err;
  }
});
