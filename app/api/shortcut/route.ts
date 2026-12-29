import { env } from "@/lib/env";
import { sniff } from "@/lib/images";
import { ingestReceipt, IngestError } from "@/lib/receipts/ingest";
import { enoughForNow, keyHolder } from "@/lib/shortcut/keys";

export const dynamic = "force-dynamic";

/**
 * Where the iPhone Shortcut (lib/shortcut/file.ts) sends receipts. Someone's
 * key opens this and nothing else: it can add receipts, never see any. No
 * cookies are looked at, so another website can't use somebody's sign-in here.
 *
 * The Shortcut shows `problem` if there is one and counts what's `added`; it
 * can't see the status.
 */
const say = (status: number, body: { problem?: string; added?: string; ok?: true }) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

const NO_KEY = "This Shortcut’s link was replaced or turned off. In Receipts, go to Settings, then iPhone Shortcut, and set it up again.";
const NOT_ONE = "That isn’t a photo or a PDF. To add a web page, share it as a PDF.";

const answer = (fn: (request: Request) => Promise<Response>) => async (request: Request) => {
  try {
    return await fn(request);
  } catch (err) {
    console.error(err);
    return say(500, { problem: "Something went wrong on our side. Try again in a minute." });
  }
};

/** Asked before the camera opens, so nobody takes a photo that has nowhere to go. */
export const GET = answer(async (request) => ((await keyHolder(request.headers.get("authorization"))) ? say(200, { ok: true }) : say(401, { problem: NO_KEY })));

/** One photo or PDF, as `file` in a form: one receipt. */
export const POST = answer(async (request) => {
  const userId = await keyHolder(request.headers.get("authorization"));
  if (!userId) return say(401, { problem: NO_KEY });
  const tooBig = { problem: `That’s larger than ${Math.round(env.maxUploadBytes / 1_048_576)} MB.` };
  if (Number(request.headers.get("content-length")) > env.maxUploadBytes + 100_000) return say(413, tooBig);
  if (await enoughForNow(userId)) return say(429, { problem: "That’s a lot of receipts at once. Try the rest in an hour." });

  const file = (await request.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || file.size === 0) return say(400, { problem: NOT_ONE });
  if (file.size > env.maxUploadBytes) return say(413, tooBig);
  const data = Buffer.from(await file.arrayBuffer());
  if (!sniff(data)) return say(415, { problem: NOT_ONE });
  try {
    const { id, duplicate } = await ingestReceipt({ files: [{ data, name: file.name }], uploadedById: userId, source: "shortcut" });
    return duplicate ? say(409, { problem: "You already have that one." }) : say(201, { added: id });
  } catch (err) {
    if (err instanceof IngestError) return say(err.status, { problem: err.message });
    throw err;
  }
});
