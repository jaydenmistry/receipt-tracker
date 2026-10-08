import { Readable } from "node:stream";
import { handle, jsonError } from "@/lib/api";
import { env } from "@/lib/env";
import { buildArchive } from "@/lib/exports/archive";
import { loadExportReceipts, yearRange } from "@/lib/exports/data";
import { buildSummaryPdf } from "@/lib/exports/summary";
import { buildTaxPacket } from "@/lib/exports/tax-packet";
import { buildWorkbook } from "@/lib/exports/workbook";
import { assertUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const KINDS = ["workbook", "summary", "tax-packet", "archive"] as const;
type Kind = (typeof KINDS)[number];

function download(body: BodyInit, type: string, filename: string): Response {
  return new Response(body, {
    headers: {
      "content-type": type,
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "private, no-store",
    },
  });
}

/** Everything someone can see for a year (or all years, for the workbook and summary). */
export const GET = handle(async (request: Request, ctx: { params: Promise<{ kind: string }> }) => {
  const user = await assertUser("viewer");
  const { kind } = await ctx.params;
  if (!KINDS.includes(kind as Kind)) return jsonError(404, "Not found");
  const range = yearRange(new URL(request.url).searchParams.get("year"));
  if (!range || (range.label === "all" && (kind === "tax-packet" || kind === "archive"))) return jsonError(400, "Pick a year.");

  const receipts = await loadExportReceipts(user.id, range.from, range.to);
  const label = range.label === "all" ? "all years" : range.label;
  const file = range.label === "all" ? "all" : range.label;
  const opts = { year: label, who: user.name.split(" ")[0] || user.name, tz: env.timezone, includesPrivate: receipts.some((x) => x.private) };

  switch (kind as Kind) {
    case "workbook":
      return download(new Uint8Array(await buildWorkbook(receipts)), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `receipts-${file}.xlsx`);
    case "summary":
      return download(new Uint8Array(await buildSummaryPdf(receipts, opts)), "application/pdf", `spending-summary-${file}.pdf`);
    case "tax-packet":
      return download(new Uint8Array(await buildTaxPacket(receipts, opts)), "application/pdf", `tax-packet-${file}.pdf`);
    case "archive": {
      const zip = await buildArchive(receipts, opts);
      return download(Readable.toWeb(zip.outputStream as Readable) as ReadableStream, "application/zip", `receipts-${file}.zip`);
    }
  }
});
