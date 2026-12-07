import { and, eq } from "drizzle-orm";
import { handle, jsonError, sameOrigin } from "@/lib/api";
import { getCharge, linkCharge } from "@/lib/bank";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { ingestReceipt, IngestError, type ReceiptSource } from "@/lib/receipts/ingest";
import { assertUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const MAX_FILES = 20;

/**
 * Upload receipt photos/PDFs.
 * form fields: files (1..20), mode = pages | separate, source = camera | upload,
 * visibility = household | private, ownerId, note,
 * chargeId (the bank charge this one receipt is for)
 */
export const POST = handle(async (request: Request) => {
  if (!sameOrigin(request)) return jsonError(403, "Cross-site request refused.");
  const user = await assertUser("member");

  const form = await request.formData().catch(() => null);
  if (!form) return jsonError(400, "Expected a multipart form.");

  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return jsonError(400, "Choose at least one photo or PDF.");
  if (files.length > MAX_FILES) return jsonError(400, `At most ${MAX_FILES} files at once.`);
  const tooBig = files.find((f) => f.size > env.maxUploadBytes);
  if (tooBig) return jsonError(413, `${tooBig.name} is larger than ${Math.round(env.maxUploadBytes / 1_048_576)} MB.`);

  const mode = form.get("mode") === "separate" ? "separate" : "pages";
  const source: ReceiptSource = form.get("source") === "camera" ? "camera" : form.get("source") === "share" ? "share" : "upload";
  const visibility = form.get("visibility") === "private" ? "private" : "household";
  const note = String(form.get("note") ?? "").slice(0, 500) || null;

  let ownerId = user.id;
  const requestedOwner = String(form.get("ownerId") ?? "");
  if (requestedOwner && requestedOwner !== user.id) {
    const owner = await db.query.user.findFirst({ where: and(eq(schema.user.id, requestedOwner), eq(schema.user.disabled, false)) });
    if (!owner) return jsonError(400, "Unknown person.");
    ownerId = owner.id;
  }

  const groups = mode === "separate" ? files.map((f) => [f]) : [files];
  const results: { id?: string; duplicate?: boolean; error?: string; name?: string }[] = [];
  for (const group of groups) {
    try {
      const incoming = await Promise.all(group.map(async (f) => ({ data: Buffer.from(await f.arrayBuffer()), name: f.name })));
      const r = await ingestReceipt({ files: incoming, uploadedById: user.id, ownerId, visibility, source, note });
      results.push(r);
    } catch (err) {
      if (err instanceof IngestError) results.push({ error: err.message, name: group[0]?.name });
      else throw err;
    }
  }

  // A photo added for a bank charge belongs to it, whatever it turns out to say.
  const chargeId = String(form.get("chargeId") ?? "");
  const only = results.length === 1 ? results[0]?.id : undefined;
  if (chargeId && only) {
    const charge = await getCharge(user.id, chargeId);
    if (charge && charge.state !== "auto" && charge.state !== "confirmed") await linkCharge(charge.id, only, user.id);
  }

  const created = results.some((r) => r.id && !r.duplicate);
  const status = created ? 201 : results.every((r) => r.error) ? 422 : 200;
  return Response.json({ receipts: results }, { status, headers: { "cache-control": "no-store" } });
});
