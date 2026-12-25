import "server-only";
import { and, asc, gte, inArray, lte, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { visibleTo } from "@/lib/receipts/access";
import type { SpendReceipt } from "@/lib/spending/allocate";
import { loadPeople, loadSplits, payerOf, theirFriend } from "@/lib/split";
import { outsideCents, outsideFraction, type SplitInput, type SplitMode, userWho, type Who } from "@/lib/split/shares";

const r = schema.receipts;

export interface ExportItem {
  description: string;
  quantity: number;
  unitPriceCents: number | null;
  totalCents: number;
  categoryId: string | null;
  taxType: string | null;
  /** Given back for a refund. */
  returned?: boolean;
  /** Who this line is for, when the receipt is split by item. */
  who?: Who[];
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
  feesCents: number | null;
  discountCents: number | null;
  totalCents: number | null;
  paymentMethod: string | null;
  cardBrand: string | null;
  ownerId: string | null;
  /** Whose it is; everyone it's for, when it's split. */
  owner: string | null;
  /** Who paid, when that's someone else or it's split. */
  paidBy?: string | null;
  /** Who pays for it in the end, or for someone's part, when that's not whoever it's for. */
  coveredBy?: string | null;
  /** Someone else's friends were in on it, which isn't mentioned. */
  quiet?: boolean;
  split?: SpendReceipt["split"];
  private: boolean;
  status: string;
  taxType: string | null;
  notes: string | null;
  returnBy: string | null;
  source: string;
  items: ExportItem[];
  files: ExportFile[];
}

const inputOf = (x: ExportReceipt): SplitInput | null => (x.split && x.totalCents !== null ? { ...x.split, total: x.totalCents, lines: x.items.map((it) => ({ cents: it.totalCents, who: it.who ?? [] })) } : null);

/** What friends' shares of it come to: not the household's spending. */
export function friendsCents(x: ExportReceipt): number {
  const input = inputOf(x);
  return input ? outsideCents(input, x.split!.outside) : 0;
}

/** The household's part of the total. */
export const ourCents = (x: ExportReceipt): number => (x.totalCents ?? 0) - friendsCents(x);

/** The household's part of one line. */
export function ourItemCents(x: ExportReceipt, it: ExportItem): number {
  const input = inputOf(x);
  return input ? Math.round(it.totalCents * (1 - outsideFraction(input, x.split!.outside, { cents: it.totalCents, who: it.who ?? [] }))) : it.totalCents;
}

export const spendReceipt = (x: ExportReceipt): SpendReceipt => ({ id: x.id, date: x.date, ownerId: x.ownerId, categoryId: x.categoryId, totalCents: x.totalCents ?? 0, merchantId: x.merchantId, merchantName: x.merchant, items: x.items, split: x.split });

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
    loadPeople(),
  ]);
  const ids = rows.map((x) => x.id);
  const splits = await loadSplits(rows.filter((x) => x.splitMode !== null).map((x) => x.id));
  const outside = new Set([...people.values()].filter((p) => !p.household).map((p) => p.who));
  const toSee = (w: Who) => !theirFriend(people.get(w), userId);
  const names = (who: Who[]) => who.filter(toSee).map((w) => people.get(w)?.name).filter(Boolean).join(", ") || null;
  const items = new Map<string, ExportItem[]>();
  const files = new Map<string, ExportFile[]>();
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = ids.slice(i, i + 1000);
    const [li, rf] = await Promise.all([
      db.select().from(schema.lineItems).where(inArray(schema.lineItems.receiptId, chunk)).orderBy(asc(schema.lineItems.position)),
      db.select().from(schema.receiptFiles).where(and(inArray(schema.receiptFiles.receiptId, chunk), ne(schema.receiptFiles.kind, "replaced"))).orderBy(asc(schema.receiptFiles.pageNo)),
    ]);
    for (const it of li)
      items.set(it.receiptId, [
        ...(items.get(it.receiptId) ?? []),
        { description: it.normalizedName ?? it.description, quantity: it.quantity, unitPriceCents: it.unitPriceCents, totalCents: it.totalCents, categoryId: it.categoryId, taxType: it.taxType, returned: it.returned, who: splits.get(it.receiptId)?.lines.get(it.id) },
      ]);
    for (const f of rf) files.set(f.receiptId, [...(files.get(f.receiptId) ?? []), { kind: f.kind, pageNo: f.pageNo, originalKey: f.originalKey, displayKey: f.displayKey, mime: f.mime }]);
  }
  return rows.map((x) => {
    const s = splits.get(x.id);
    return {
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
      feesCents: x.feesCents,
      discountCents: x.discountCents,
      totalCents: x.totalCents,
      paymentMethod: x.paymentMethod,
      cardBrand: x.cardBrand,
      ownerId: x.ownerId,
      owner: (s && names(s.people.map((p) => p.who))) ?? (x.ownerId ? names([userWho(x.ownerId)]) : null),
      quiet: s?.people.some((p) => !toSee(p.who)),
      paidBy: x.paidById && (s || x.paidById !== x.ownerId) ? names([payerOf(x)]) : null,
      coveredBy: names([...new Set(s?.people.flatMap((p) => p.coveredBy ?? []))]),
      split: s && { payer: payerOf(x), mode: x.splitMode as SplitMode, people: s.people, outside },
      private: x.visibility !== "household",
      status: x.status,
      taxType: x.taxType,
      notes: x.notes,
      returnBy: x.returnBy,
      source: x.source,
      items: items.get(x.id) ?? [],
      files: files.get(x.id) ?? [],
    };
  });
}

/** "2026" → its date range; "all" → everything. */
export function yearRange(year: string | null): { from: string; to: string; label: string } | null {
  if (year === "all") return { from: "1900-01-01", to: "2999-12-31", label: "all" };
  if (!year || !/^\d{4}$/.test(year)) return null;
  const y = Number(year);
  if (y < 2000 || y > 2100) return null;
  return { from: `${y}-01-01`, to: `${y}-12-31`, label: String(y) };
}
