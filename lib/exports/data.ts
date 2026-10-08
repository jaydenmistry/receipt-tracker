import "server-only";
import { and, asc, gte, inArray, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { visibleTo } from "@/lib/receipts/access";
import { householdPeople } from "@/lib/receipts/queries";

const r = schema.receipts;

export interface ExportItem {
  description: string;
  quantity: number;
  unitPriceCents: number | null;
  totalCents: number;
  categoryId: string | null;
  taxType: string | null;
}

export interface ExportFile {
  kind: string;
  pageNo: number;
  originalKey: string;
  displayKey: string | null;
  mime: string;
}

export interface ExportReceipt {
  id: string;
  date: string;
  time: string | null;
  merchant: string | null;
  merchantId: string | null;
  address: string | null;
  categoryId: string | null;
  subtotalCents: number | null;
  taxCents: number | null;
  tipCents: number | null;
  discountCents: number | null;
  totalCents: number | null;
  paymentMethod: string | null;
  cardBrand: string | null;
  ownerId: string | null;
  owner: string | null;
  private: boolean;
  status: string;
  taxType: string | null;
  notes: string | null;
  returnBy: string | null;
  source: string;
  items: ExportItem[];
  files: ExportFile[];
}

/**
 * Receipts someone can see (household ones plus their own private ones) that
 * have been read, dated within [from, to]. Oldest first.
 */
export async function loadExportReceipts(userId: string, from: string, to: string): Promise<ExportReceipt[]> {
  const [rows, people] = await Promise.all([
    db
      .select()
      .from(r)
      .where(and(visibleTo(userId), inArray(r.status, ["filed", "needs_review"]), gte(r.purchaseDate, from), lte(r.purchaseDate, to)))
      .orderBy(asc(r.purchaseDate), asc(r.createdAt)),
    householdPeople(),
  ]);
  const name = new Map(people.map((p) => [p.id, p.name]));
  const ids = rows.map((x) => x.id);
  const items = new Map<string, ExportItem[]>();
  const files = new Map<string, ExportFile[]>();
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = ids.slice(i, i + 1000);
    const [li, rf] = await Promise.all([
      db.select().from(schema.lineItems).where(inArray(schema.lineItems.receiptId, chunk)).orderBy(asc(schema.lineItems.position)),
      db.select().from(schema.receiptFiles).where(inArray(schema.receiptFiles.receiptId, chunk)).orderBy(asc(schema.receiptFiles.pageNo)),
    ]);
    for (const it of li)
      items.set(it.receiptId, [
        ...(items.get(it.receiptId) ?? []),
        { description: it.normalizedName ?? it.description, quantity: it.quantity, unitPriceCents: it.unitPriceCents, totalCents: it.totalCents, categoryId: it.categoryId, taxType: it.taxType },
      ]);
    for (const f of rf) files.set(f.receiptId, [...(files.get(f.receiptId) ?? []), { kind: f.kind, pageNo: f.pageNo, originalKey: f.originalKey, displayKey: f.displayKey, mime: f.mime }]);
  }
  return rows.map((x) => ({
    id: x.id,
    date: x.purchaseDate!,
    time: x.purchaseTime,
    merchant: x.merchantName,
    merchantId: x.merchantId,
    address: x.merchantAddress,
    categoryId: x.categoryId,
    subtotalCents: x.subtotalCents,
    taxCents: x.taxCents,
    tipCents: x.tipCents,
    discountCents: x.discountCents,
    totalCents: x.totalCents,
    paymentMethod: x.paymentMethod,
    cardBrand: x.cardBrand,
    ownerId: x.ownerId,
    owner: x.ownerId ? (name.get(x.ownerId) ?? null) : null,
    private: x.visibility !== "household",
    status: x.status,
    taxType: x.taxType,
    notes: x.notes,
    returnBy: x.returnBy,
    source: x.source,
    items: items.get(x.id) ?? [],
    files: files.get(x.id) ?? [],
  }));
}

/** "2026" → its date range; "all" → everything. */
export function yearRange(year: string | null): { from: string; to: string; label: string } | null {
  if (year === "all") return { from: "1900-01-01", to: "2999-12-31", label: "all" };
  if (!year || !/^\d{4}$/.test(year)) return null;
  const y = Number(year);
  if (y < 2000 || y > 2100) return null;
  return { from: `${y}-01-01`, to: `${y}-12-31`, label: String(y) };
}
