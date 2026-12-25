import "server-only";
import { env } from "@/lib/env";
import { allocate } from "@/lib/spending/allocate";
import { loadCategoryTree } from "@/lib/spending";
import { taxLabel } from "@/lib/taxes";
import { type ExportReceipt, friendsCents, spendReceipt } from "./data";
import { buildXlsx, type Sheet } from "./xlsx";

type Tree = Awaited<ReturnType<typeof loadCategoryTree>>;

const STATUS: Record<string, string> = { filed: "Filed", needs_review: "Needs a check" };

export function categoryLabels(tree: Tree, id: string | null): { category: string; subcategory: string } {
  const c = id ? tree.byId.get(id) : undefined;
  if (!c) return { category: "Uncategorized", subcategory: "" };
  const parent = c.parentId ? tree.byId.get(c.parentId) : undefined;
  return parent ? { category: parent.name, subcategory: c.name } : { category: c.name, subcategory: "" };
}

function paidWith(x: ExportReceipt): string {
  return [x.cardBrand, x.paymentMethod].filter(Boolean).join(" ");
}

export function workbookSheets(receipts: ExportReceipt[], tree: Tree): Sheet[] {
  const link = (id: string) => ({ url: `${env.appUrl}/receipts/${id}`, label: "Open" });
  let total = 0;
  // Only there when something was bought for someone else.
  const shared = receipts.some((x) => x.paidBy);
  const covered = receipts.some((x) => x.coveredBy);
  let friends = 0;

  const receiptsSheet: Sheet = {
    name: "Receipts",
    columns: [
      { header: "Date", type: "date" },
      { header: "Store", type: "text", width: 26 },
      { header: "Category", type: "text" },
      { header: "Subcategory", type: "text" },
      { header: "Total", type: "money" },
      { header: "Tax", type: "money", width: 10 },
      { header: "Tip", type: "money", width: 10 },
      { header: "Shipping & fees", type: "money", width: 15 },
      { header: "Subtotal", type: "money" },
      { header: "Paid with", type: "text", width: 14 },
      { header: "Whose", type: "text", width: 12 },
      { header: "Private", type: "text", width: 8 },
      { header: "Tax deductible", type: "text", width: 16 },
      { header: "Return by", type: "date" },
      { header: "Notes", type: "text", width: 30 },
      { header: "Status", type: "text", width: 13 },
      { header: "Receipt", type: "link", width: 9 },
      ...(shared ? [{ header: "Paid by", type: "text" as const, width: 14 }, { header: "Friends' share", type: "money" as const, width: 14 }] : []),
      ...(covered ? [{ header: "Covered by", type: "text" as const, width: 20 }] : []),
    ],
    rows: receipts.map((x) => {
      const { category, subcategory } = categoryLabels(tree, x.categoryId);
      total += x.totalCents ?? 0;
      const theirs = x.quiet ? 0 : friendsCents(x);
      friends += theirs;
      return [
        x.date,
        x.merchant ?? "",
        category,
        subcategory,
        x.totalCents,
        x.taxCents,
        x.tipCents,
        x.feesCents,
        x.subtotalCents,
        paidWith(x),
        x.owner ?? "",
        x.private ? "Yes" : "",
        taxLabel(x.taxType) ?? "",
        x.returnBy,
        x.notes ?? "",
        STATUS[x.status] ?? x.status,
        link(x.id),
        ...(shared ? [x.paidBy ?? x.owner ?? "", theirs || null] : []),
        ...(covered ? [x.coveredBy ?? ""] : []),
      ];
    }),
  };
  if (receipts.length) {
    receiptsSheet.rows.push(["Total", "", "", "", total, ...(shared ? [...Array<string>(13).fill(""), friends || null] : [])]);
    receiptsSheet.boldRows = [receiptsSheet.rows.length - 1];
  }

  const itemsSheet: Sheet = {
    name: "Items",
    columns: [
      { header: "Date", type: "date" },
      { header: "Store", type: "text", width: 26 },
      { header: "Item", type: "text", width: 34 },
      { header: "Qty", type: "number", width: 6 },
      { header: "Each", type: "money", width: 10 },
      { header: "Total", type: "money" },
      { header: "Category", type: "text" },
      { header: "Subcategory", type: "text" },
      { header: "Tax deductible", type: "text", width: 16 },
      { header: "Receipt", type: "link", width: 9 },
    ],
    rows: receipts.flatMap((x) =>
      x.items.map((it) => {
        const { category, subcategory } = categoryLabels(tree, it.categoryId ?? x.categoryId);
        return [x.date, x.merchant ?? "", it.description, it.quantity, it.unitPriceCents, it.totalCents, category, subcategory, taxLabel(it.taxType ?? x.taxType) ?? "", link(x.id)];
      }),
    ),
  };

  // Month × top-level category, split by line item the same way the dashboard does, without friends' shares.
  const byMonth = new Map<string, Map<string, number>>();
  const catTotals = new Map<string, number>();
  for (const x of receipts) {
    if (x.totalCents === null) continue;
    const allocs = allocate(spendReceipt(x));
    for (const a of allocs) {
      const month = a.date.slice(0, 7);
      const cat = categoryLabels(tree, tree.top(a.categoryId)).category;
      const m = byMonth.get(month) ?? new Map<string, number>();
      m.set(cat, (m.get(cat) ?? 0) + a.cents);
      byMonth.set(month, m);
      catTotals.set(cat, (catTotals.get(cat) ?? 0) + a.cents);
    }
  }
  const cats = [...catTotals.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const months = [...byMonth.keys()].sort();
  const monthSheet: Sheet = {
    name: "By month",
    columns: [{ header: "Month", type: "text", width: 10 }, ...cats.map((c) => ({ header: c, type: "money" as const, width: Math.max(12, c.length + 2) })), { header: "Total", type: "money" }],
    rows: months.map((m) => {
      const row = byMonth.get(m)!;
      return [m, ...cats.map((c) => row.get(c) ?? 0), [...row.values()].reduce((s, v) => s + v, 0)];
    }),
  };
  if (months.length) {
    monthSheet.rows.push(["Total", ...cats.map((c) => catTotals.get(c) ?? 0), [...catTotals.values()].reduce((s, v) => s + v, 0)]);
    monthSheet.boldRows = [monthSheet.rows.length - 1];
  }

  return [receiptsSheet, itemsSheet, monthSheet];
}

export async function buildWorkbook(receipts: ExportReceipt[]): Promise<Buffer> {
  return buildXlsx(workbookSheets(receipts, await loadCategoryTree()));
}
