import { Readable } from "node:stream";
import { handle, jsonError } from "@/lib/api";
import { getSplit } from "@/lib/photo/splits";
import { assertUser } from "@/lib/session";
import { fileSize, streamFile } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** A photo of several receipts that's waiting to be cut up, for whoever took it. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await assertUser("member");
  const { id } = await ctx.params;
  const split = /^[0-9a-f-]{36}$/.test(id) ? await getSplit(user.id, id) : null;
  const size = split && (await fileSize(split.displayKey));
  if (!split || size === null) return jsonError(404, "Not found");
  return new Response(Readable.toWeb(streamFile(split.displayKey)) as ReadableStream, {
    headers: { "content-type": "image/jpeg", "content-length": String(size), "cache-control": "private, max-age=86400, immutable", "x-content-type-options": "nosniff" },
  });
});
