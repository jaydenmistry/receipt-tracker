import "server-only";
import { money } from "@/lib/format";
import { loadCategoryTree } from "@/lib/spending";
import { allocate } from "@/lib/spending/allocate";
import { TAX_TYPES, taxLabel } from "@/lib/taxes";
import { type ExportReceipt, ourCents, ourItemCents, spendReceipt } from "./data";
import { Layout } from "./pdf-layout";
import { categoryLabels } from "./workbook";

export interface Deductible {
  receipt: ExportReceipt;
  taxType: string;
  cents: number;
  what: string;
}

/** Same rule as the Taxes page: a deductible receipt counts in full; otherwise its marked items do. Friends' shares don't. */
export function deductibles(receipts: ExportReceipt[], categoryName: (id: string | null) => string): Deductible[] {
  const out: Deductible[] = [];
  for (const x of receipts) {
    const add = (taxType: string, whole: number, cents: number, what: string) => {
      if (cents !== 0 || whole === 0) out.push({ receipt: x, taxType, cents, what });
    };
    if (x.taxType && x.totalCents !== null) add(x.taxType, x.totalCents, ourCents(x), categoryName(x.categoryId));
    else if (!x.taxType) for (const it of x.items) if (it.taxType) add(it.taxType, it.totalCents, ourItemCents(x, it), it.description);
  }
  return out;
}

export function byTaxType(entries: Deductible[]): { type: string; label: string; cents: number; count: number }[] {
  const order = Object.keys(TAX_TYPES);
  const m = new Map<string, { cents: number; count: number }>();
  for (const e of entries) {
    const t = m.get(e.taxType) ?? { cents: 0, count: 0 };
    t.cents += e.cents;
    t.count += 1;
    m.set(e.taxType, t);
  }
  return [...m.entries()].map(([type, v]) => ({ type, label: taxLabel(type) ?? type, ...v })).sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function generatedOn(tz: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: tz }).format(new Date());
}

export async function buildSummaryPdf(receipts: ExportReceipt[], opts: { year: string; who: string; tz: string; includesPrivate: boolean }): Promise<Buffer> {
  const tree = await loadCategoryTree();
  // Something bought entirely for a friend isn't in here at all.
  const counted = receipts.filter((x) => x.totalCents !== null && (x.totalCents === 0 || ourCents(x) !== 0));
  const total = counted.reduce((s, x) => s + ourCents(x), 0);
  const l = await Layout.create(`Spending summary ${opts.year}`, `Spending summary ${opts.year} · generated ${generatedOn(opts.tz)} for ${opts.who}`);

  const sub = [
    `${counted.length === 1 ? "1 receipt" : `${counted.length} receipts`}, generated ${generatedOn(opts.tz)}.`,
    opts.includesPrivate ? `Includes household receipts and ${opts.who}'s private ones.` : "Household receipts.",
    receipts.some((x) => x.status === "needs_review") ? "Some receipts were still waiting for a check." : "",
  ]
    .filter(Boolean)
    .join(" ");
  l.title(`Spending summary ${opts.year}`, sub);

  // By month
  const months = new Map<string, { cents: number; n: number }>();
  for (const x of counted) {
    const m = months.get(x.date.slice(0, 7)) ?? { cents: 0, n: 0 };
    m.cents += ourCents(x);
    m.n += 1;
    months.set(x.date.slice(0, 7), m);
  }
  const monthKeys = [...months.keys()].sort();
  const activeMonths = Math.max(1, monthKeys.length);
  l.stats([
    { label: "Total spent", value: money(total) },
    { label: "Receipts", value: String(counted.length) },
    { label: "Average month", value: money(Math.round(total / activeMonths)) },
  ]);

  const maxMonth = Math.max(1, ...[...months.values()].map((m) => m.cents));
  l.heading("By month");
  l.table(
    [
      { header: "Month", width: 3 },
      { header: "Receipts", width: 1.4, align: "right" },
      { header: "Spent", width: 2, align: "right" },
      { header: "", width: 5, bar: true },
    ],
    monthKeys.map((k) => {
      const m = months.get(k)!;
      const [y, mo] = k.split("-");
      return [`${MONTHS[Number(mo) - 1]} ${y}`, m.n, money(m.cents), m.cents / maxMonth];
    }),
  );

  // By category (top level, split by line item like the dashboard)
  const cats = new Map<string, number>();
  for (const x of counted) {
    for (const a of allocate(spendReceipt(x))) {
      const name = categoryLabels(tree, tree.top(a.categoryId)).category;
      cats.set(name, (cats.get(name) ?? 0) + a.cents);
    }
  }
  const catRows = [...cats.entries()].sort((a, b) => b[1] - a[1]);
  l.heading("By category");
  l.table(
    [
      { header: "Category", width: 4 },
      { header: "Spent", width: 2, align: "right" },
      { header: "Share", width: 1.4, align: "right" },
      { header: "", width: 4, bar: true },
    ],
    catRows.map(([name, cents]) => [name, money(cents), total ? `${Math.round((cents / total) * 100)}%` : "", total ? cents / catRows[0]![1] : 0]),
  );

  // Stores
  const stores = new Map<string, { cents: number; n: number }>();
  for (const x of counted) {
    const key = x.merchant ?? "Unknown store";
    const s = stores.get(key) ?? { cents: 0, n: 0 };
    s.cents += ourCents(x);
    s.n += 1;
    stores.set(key, s);
  }
  const top = [...stores.entries()].sort((a, b) => b[1].cents - a[1].cents).slice(0, 15);
  l.heading("Where the money went", stores.size > 15 ? `top 15 of ${stores.size} stores` : undefined);
  l.table(
    [
      { header: "Store", width: 5 },
      { header: "Visits", width: 1.2, align: "right" },
      { header: "Spent", width: 2, align: "right" },
    ],
    top.map(([name, s]) => [name, s.n, money(s.cents)]),
  );

  // Deductible
  const ded = byTaxType(deductibles(counted, (id) => categoryLabels(tree, id).subcategory || categoryLabels(tree, id).category));
  if (ded.length) {
    l.heading("Possibly deductible");
    l.table(
      [
        { header: "Type", width: 4 },
        { header: "Entries", width: 1.4, align: "right" },
        { header: "Amount", width: 2, align: "right" },
      ],
      [...ded.map((d) => [d.label, d.count, money(d.cents)]), ["Total", ded.reduce((s, d) => s + d.count, 0), money(ded.reduce((s, d) => s + d.cents, 0))]],
      { boldLast: true },
    );
    l.paragraph("Marked by your household as possibly tax-relevant. The tax packet export lists each entry with its receipt.", { size: 9 });
  }

  return l.finish();
}
