import { handle, jsonError, sameOrigin } from "@/lib/api";
import { getCharge, linkCharge } from "@/lib/bank";
import { env } from "@/lib/env";
import { startSplit } from "@/lib/photo/splits";
import { validDate } from "@/lib/receipts/derive";
import { todayIso } from "@/lib/receipts/extract";
import { ingestReceipt, IngestError } from "@/lib/receipts/ingest";
import { dropOff } from "@/lib/send-backs";
import { assertUser } from "@/lib/session";
import { asBought, type Bought, canCover, canPick, loadPeople, startOf } from "@/lib/split";
import { partsOf, someoneOwes } from "@/lib/split/choices";
import { MOST_PEOPLE, userWho } from "@/lib/split/shares";

export const dynamic = "force-dynamic";

const MAX_FILES = 20;

/**
 * Upload receipt photos/PDFs.
 * form fields: files (1..20), mode = pages | separate | split (each photo shows several receipts), source = camera | upload,
 * visibility = household | private, note,
 * forWho (who it's for, comma-separated) and paidById, when it isn't just the uploader; coveredBy (who pays for the uploader's part, comma-separated);
 * assumed = 1 when all of that is only what the app started with,
 * chargeId (the bank charge this one receipt is for),
 * slip = 1 when it's for something going back to a store,
 * dropOffFor (returns, comma-separated: this is what they gave for them at the counter) and droppedOn. It comes here like a
 * receipt, so a store without a signal is no problem: the phone keeps the photo and sends it later (lib/client/upload-queue).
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

  const dropOffFor = String(form.get("dropOffFor") ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/.test(x));
  if (dropOffFor.length) {
    const day = validDate(String(form.get("droppedOn") ?? ""));
    try {
      const ids = await dropOff(user.id, dropOffFor, day && day <= todayIso() ? day : todayIso(), await Promise.all(files.map(async (f) => ({ data: Buffer.from(await f.arrayBuffer()), name: f.name }))));
      return ids ? Response.json({ receipts: [], returns: ids }, { status: 201, headers: { "cache-control": "no-store" } }) : jsonError(404, "That return isn’t here any more.");
    } catch (err) {
      if (err instanceof IngestError) return jsonError(err.status, err.message);
      throw err;
    }
  }

  const mode = form.get("mode") === "separate" ? "separate" : form.get("mode") === "split" ? "split" : "pages";
  const source = form.get("source") === "camera" ? "camera" : form.get("source") === "share" ? "share" : "upload";
  const visibility = form.get("visibility") === "private" ? "private" : "household";
  const note = String(form.get("note") ?? "").slice(0, 500) || null;

  // `ownerId` is what receipts queued offline by an older version of the app say.
  const old = String(form.get("ownerId") ?? "");
  const list = (field: string) => [...new Set(String(form.get(field) ?? "").split(",").filter(Boolean))];
  const said = list("forWho");
  const payer = String(form.get("paidById") ?? "");
  let bought: Bought | undefined;
  if (said.length || (old && old !== user.id)) {
    const forWho = said.length ? said : [userWho(old)];
    const coveredBy = list("coveredBy");
    const people = await loadPeople();
    const ok = (w: string) => Boolean(people.get(w) && canPick(people.get(w)!, user.id));
    const me = userWho(user.id);
    const everyone = [...people.values()];
    const parts = partsOf(forWho, everyone, me, coveredBy);
    if (forWho.length > MOST_PEOPLE || ![...forWho, ...coveredBy].every(ok) || (payer && !ok(userWho(payer))) || !canCover(people, parts)) return jsonError(400, "Unknown person.");
    // Between people who pay together it makes no difference which of them paid, so it stays open. With anyone else in it, whoever adds it paid, unless they say.
    const between = !someoneOwes(parts, everyone, me);
    const paidById = between && (!payer || payer === user.id) ? null : payer || (said.length ? user.id : old);
    const justMine = parts.length === 1 && parts[0]!.who === me && !parts[0]!.coveredBy && (paidById ?? user.id) === user.id;
    // Someone whose receipts start out another way has to say it's just theirs; for anyone else that goes without saying.
    if (!justMine || startOf(user.id, people)) bought = asBought(paidById, parts, (paidById ?? user.id) === user.id && form.get("assumed") === "1");
  }

  if (mode === "split") {
    const splits: { id?: string; error?: string }[] = [];
    for (const f of files) {
      try {
        splits.push(await startSplit({ file: { data: Buffer.from(await f.arrayBuffer()), name: f.name }, userId: user.id, options: { source, visibility, note, bought } }));
      } catch (err) {
        if (!(err instanceof IngestError)) throw err;
        splits.push({ error: err.message });
      }
    }
    return Response.json({ receipts: splits.filter((x) => x.error), splits: splits.filter((x) => x.id) }, { status: splits.some((x) => x.id) ? 201 : 422, headers: { "cache-control": "no-store" } });
  }

  const groups = mode === "separate" ? files.map((f) => [f]) : [files];
  const results: { id?: string; duplicate?: boolean; error?: string; name?: string }[] = [];
  for (const group of groups) {
    try {
      const incoming = await Promise.all(group.map(async (f) => ({ data: Buffer.from(await f.arrayBuffer()), name: f.name })));
      const r = await ingestReceipt({ files: incoming, uploadedById: user.id, bought, visibility, source, note, slip: form.get("slip") === "1" });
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
