import "server-only";
import path from "node:path";
import { ZipFile } from "yazl";
import { loadCategoryTree } from "@/lib/spending";
import { fileSize, resolveKey } from "@/lib/storage";
import type { ExportReceipt } from "./data";
import { buildSummaryPdf } from "./summary";
import { buildTaxPacket } from "./tax-packet";
import { workbookSheets } from "./workbook";
import { buildXlsx } from "./xlsx";

const EXT: Record<string, string> = { "image/jpeg": ".jpg", "image/png": ".png", "image/heic": ".heic", "image/heif": ".heif", "image/webp": ".webp", "application/pdf": ".pdf" };

/** A name that's safe on Windows, macOS and Linux. */
export function safeName(s: string, max = 60): string {
  return (
    s
      .replace(/[\u0000-\u001f<>:"/\\|?*]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[. ]+$/, "")
      .slice(0, max)
      .trim() || "receipt"
  );
}

export function photoName(x: Pick<ExportReceipt, "date" | "merchant" | "totalCents">, page: number, pages: number, ext: string): string {
  const amount = x.totalCents === null ? "" : ` ${(x.totalCents / 100).toFixed(2)}`;
  return `${safeName(`${x.date} ${x.merchant ?? "Unknown store"}${amount}`)}${pages > 1 ? ` p${page}` : ""}${ext}`;
}

/**
 * Everything for a year in one zip: the workbook, the summary and tax packet
 * PDFs, and every original photo or PDF, filed by month. Streams the photos.
 */
export async function buildArchive(receipts: ExportReceipt[], opts: { year: string; who: string; tz: string; includesPrivate: boolean }): Promise<ZipFile> {
  const tree = await loadCategoryTree();
  const root = `Receipts ${opts.year}`;
  const [xlsx, summary, packet] = await Promise.all([buildXlsx(workbookSheets(receipts, tree)), buildSummaryPdf(receipts, opts), buildTaxPacket(receipts, opts)]);

  const zip = new ZipFile();
  const now = new Date();
  zip.addBuffer(xlsx, `${root}/Receipts ${opts.year}.xlsx`, { mtime: now });
  zip.addBuffer(summary, `${root}/Spending summary ${opts.year}.pdf`, { mtime: now, compress: false });
  zip.addBuffer(packet, `${root}/Tax packet ${opts.year}.pdf`, { mtime: now, compress: false });

  const used = new Set<string>();
  for (const x of receipts) {
    const files = x.files.filter((f) => f.kind !== "email");
    for (const [i, f] of files.entries()) {
      // A file that's gone from disk would break the stream mid-download, so check first.
      if ((await fileSize(f.originalKey)) === null) continue;
      const ext = (path.extname(f.originalKey).toLowerCase() || EXT[f.mime]) ?? "";
      let name = `${root}/Photos/${x.date.slice(0, 7)}/${photoName(x, i + 1, files.length, ext)}`;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = name.replace(/( \(\d+\))?(\.[^.]*)?$/, ` (${n})$2`);
      used.add(name.toLowerCase());
      zip.addFile(resolveKey(f.originalKey), name, { compress: false });
    }
  }
  zip.end();
  return zip;
}
