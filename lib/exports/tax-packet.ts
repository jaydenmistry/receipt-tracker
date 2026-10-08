import "server-only";
import { PDFDocument } from "pdf-lib";
import { formatDate, money } from "@/lib/format";
import { fileSize, getFile } from "@/lib/storage";
import { loadCategoryTree } from "@/lib/spending";
import { taxLabel } from "@/lib/taxes";
import type { ExportReceipt } from "./data";
import { INK2, Layout, PAGE } from "./pdf-layout";
import { byTaxType, deductibles, generatedOn } from "./summary";
import { categoryLabels } from "./workbook";

async function readOrNull(key: string | null): Promise<Buffer | null> {
  if (!key) return null;
  try {
    return await getFile(key);
  } catch {
    return null;
  }
}

/**
 * One PDF for the accountant: totals by type, every entry, then each receipt's
 * pages (the stored JPEGs; a PDF receipt's own pages if there are none).
 */
export async function buildTaxPacket(receipts: ExportReceipt[], opts: { year: string; who: string; tz: string; includesPrivate: boolean }): Promise<Buffer> {
  const tree = await loadCategoryTree();
  const entries = deductibles(
    receipts.filter((x) => x.totalCents !== null || x.items.length),
    (id) => categoryLabels(tree, id).subcategory || categoryLabels(tree, id).category,
  );
  const groups = byTaxType(entries);
  const total = entries.reduce((s, e) => s + e.cents, 0);
  const l = await Layout.create(`Tax packet ${opts.year}`, `Tax packet ${opts.year} · generated ${generatedOn(opts.tz)} for ${opts.who}`);

  l.title(
    `Tax packet ${opts.year}`,
    `Purchases your household marked as possibly tax-relevant, with their receipts. Generated ${generatedOn(opts.tz)}. ${
      opts.includesPrivate ? `Includes household receipts and ${opts.who}'s private ones.` : ""
    }`,
  );
  if (entries.length === 0) {
    l.paragraph(`Nothing was marked as tax-relevant in ${opts.year}. Mark a receipt or an item on it (medical, charitable, business and so on) and it will show up here.`);
    return l.finish();
  }

  l.stats([
    { label: "Total", value: money(total) },
    { label: "Entries", value: String(entries.length) },
    { label: "Receipts", value: String(new Set(entries.map((e) => e.receipt.id)).size) },
  ]);
  l.table(
    [
      { header: "Type", width: 4 },
      { header: "Entries", width: 1.4, align: "right" },
      { header: "Amount", width: 2, align: "right" },
    ],
    [...groups.map((g) => [g.label, g.count, money(g.cents)]), ["Total", entries.length, money(total)]],
    { boldLast: true },
  );
  l.paragraph("Amounts are as read from each receipt and checked by your household. This is a record to hand to whoever does your taxes, not tax advice.", { size: 9 });

  // Receipts get numbers so the list and the pages refer to each other.
  const order = [...new Map(entries.map((e) => [e.receipt.id, e.receipt])).values()].sort((a, b) => a.date.localeCompare(b.date));
  const num = new Map(order.map((x, i) => [x.id, i + 1]));

  // Receipts with nothing on disk get a line here instead of an empty page each.
  const hasPages = async (x: ExportReceipt) => {
    for (const f of x.files) {
      if (f.displayKey && (await fileSize(f.displayKey)) !== null) return true;
      if (f.mime === "application/pdf" && (await fileSize(f.originalKey)) !== null) return true;
    }
    return false;
  };
  const missing = new Set<string>();
  for (const x of order) if (!(await hasPages(x))) missing.add(x.id);

  for (const g of groups) {
    const rows = entries.filter((e) => e.taxType === g.type).sort((a, b) => a.receipt.date.localeCompare(b.receipt.date));
    l.heading(g.label, money(g.cents));
    l.table(
      [
        { header: "#", width: 0.7, align: "right" },
        { header: "Date", width: 1.9 },
        { header: "Store", width: 3 },
        { header: "What", width: 3.6 },
        { header: "Whose", width: 1.6 },
        { header: "Amount", width: 1.8, align: "right" },
      ],
      rows.map((e) => [num.get(e.receipt.id)!, formatDate(e.receipt.date), e.receipt.merchant ?? "Unknown store", e.what, e.receipt.owner ?? "", money(e.cents)]),
    );
  }

  if (missing.size) {
    const nums = order.filter((x) => missing.has(x.id)).map((x) => `#${num.get(x.id)}`);
    l.paragraph(`No photo on file for ${nums.join(", ")}${missing.size === order.length ? "" : ". The other receipts follow, one per page"}.`, { size: 9 });
  }

  // The receipts themselves.
  for (const x of order) {
    if (missing.has(x.id)) continue;
    const mine = entries.filter((e) => e.receipt.id === x.id);
    const caption = `#${num.get(x.id)}  ${formatDate(x.date)} · ${x.merchant ?? "Unknown store"} · ${money(x.totalCents)}`;
    const detail = mine.map((e) => `${taxLabel(e.taxType)}: ${e.what} ${money(e.cents)}`).join("   ");
    const pages = x.files.filter((f) => f.kind !== "email" || f.displayKey);
    let drawn = 0;

    for (const f of pages) {
      const jpg = await readOrNull(f.displayKey);
      if (jpg) {
        try {
          const img = await l.doc.embedJpg(jpg);
          l.newPage();
          l.draw(caption, PAGE.margin, l.y - 11, 11, { bold: true });
          l.draw(l.fit(detail, 9, l.contentW), PAGE.margin, l.y - 26, 9, { color: INK2 });
          const top = l.y - 36;
          const maxW = l.contentW;
          const maxH = top - PAGE.margin - 18;
          const s = Math.min(maxW / img.width, maxH / img.height, 1.5);
          l.page.drawImage(img, { x: PAGE.margin + (maxW - img.width * s) / 2, y: top - img.height * s, width: img.width * s, height: img.height * s });
          drawn++;
          continue;
        } catch {
          // Fall through to the original.
        }
      }
      if (f.mime === "application/pdf") {
        const pdf = await readOrNull(f.originalKey);
        if (!pdf) continue;
        try {
          const src = await PDFDocument.load(pdf, { ignoreEncryption: true });
          const copied = await l.doc.copyPages(src, src.getPageIndices().slice(0, 10));
          if (copied.length && drawn === 0) {
            // Its own pages can't take a caption safely, so one goes in front.
            l.newPage();
            l.draw(caption, PAGE.margin, l.y - 11, 11, { bold: true });
            l.draw(l.fit(detail, 9, l.contentW), PAGE.margin, l.y - 26, 9, { color: INK2 });
            l.draw("The receipt's own PDF pages follow.", PAGE.margin, l.y - 44, 9, { color: INK2 });
          }
          for (const p of copied) {
            l.doc.addPage(p);
            drawn++;
          }
        } catch {
          // Unreadable PDF: noted below.
        }
      }
    }
    if (drawn === 0) {
      l.newPage();
      l.draw(caption, PAGE.margin, l.y - 11, 11, { bold: true });
      l.draw(l.fit(detail, 9, l.contentW), PAGE.margin, l.y - 26, 9, { color: INK2 });
      l.y -= 44;
      l.paragraph("The photo of this receipt isn't available.");
    }
  }

  return l.finish();
}
