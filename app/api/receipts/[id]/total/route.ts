import { and, eq } from "drizzle-orm";
import { handle, jsonError } from "@/lib/api";
import { db, schema } from "@/lib/db";
import { locateTotal } from "@/lib/photo/locate";
import { canSee, sharedWith } from "@/lib/receipts/access";
import { assertUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where the total is on one of a receipt's photos (?page=, a file's id), to show it next to "Is the total $39.37?". */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await assertUser("viewer");
  const { id } = await ctx.params;
  const page = new URL(req.url).searchParams.get("page") ?? "";
  if (!UUID.test(id) || !UUID.test(page)) return jsonError(404, "Not found");
  const f = schema.receiptFiles;
  const [hit] = await db
    .select({ displayKey: f.displayKey, receipt: schema.receipts, sharedWith })
    .from(f)
    .innerJoin(schema.receipts, eq(schema.receipts.id, f.receiptId))
    .where(and(eq(f.id, page), eq(f.receiptId, id)))
    .limit(1);
  if (!hit?.displayKey || !canSee({ ...hit.receipt, sharedWith: hit.sharedWith }, user.id)) return jsonError(404, "Not found");
  const found = await locateTotal(hit.displayKey, hit.receipt.totalCents);
  return Response.json(found, { headers: { "cache-control": found.spot ? "private, max-age=3600" : "no-store" } });
});
