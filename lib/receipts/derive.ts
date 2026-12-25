import type { Extraction } from "@/lib/ai/schema";
import { isTaxType } from "@/lib/taxes";

/**
 * Turn Claude's extraction into database-ready values and decide whether the
 * receipt can be filed automatically or needs a human look. Pure: no I/O.
 */

export type ReviewReason =
  | "not_a_receipt"
  | "several_receipts"
  | "missing_total"
  | "missing_date"
  | "future_date"
  | "old_date"
  | "totals_mismatch"
  | "items_mismatch"
  | "low_confidence"
  | "unknown_category"
  | "possible_duplicate"
  | "ocr_only"
  | "ai_failed"
  | "foreign_currency";

export interface DerivedItem {
  position: number;
  description: string;
  normalizedName: string | null;
  /** What it is without store brand or size, for matching purchases across stores. */
  product: string | null;
  size: number | null;
  unit: string | null;
  quantity: number;
  unitPriceCents: number | null;
  totalCents: number;
  categoryId: string | null;
  taxType: string | null;
  warrantyMonths: number | null;
  /** Given back for a refund. */
  returned: boolean;
}

export interface Derived {
  merchantName: string | null;
  merchantAddress: string | null;
  purchaseDate: string | null;
  purchaseTime: string | null;
  subtotalCents: number | null;
  taxCents: number | null;
  tipCents: number | null;
  /** Shipping and the like, on top of the subtotal. */
  feesCents: number | null;
  discountCents: number | null;
  totalCents: number | null;
  currency: string;
  paymentMethod: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  categoryId: string | null;
  taxType: string | null;
  returnBy: string | null;
  returnPolicy: string | null;
  confidence: number;
  issues: string[];
  items: DerivedItem[];
  reasons: ReviewReason[];
}

export function toCents(n: number | null | undefined): number | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function validDate(s: string | null | undefined): string | null {
  if (!s) return null;
  const m = ISO_DATE.exec(s.trim());
  if (!m) return null;
  const [, y, mo, d] = m;
  const dt = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (dt.getUTCFullYear() !== Number(y) || dt.getUTCMonth() !== Number(mo) - 1 || dt.getUTCDate() !== Number(d)) return null;
  return `${y}-${mo}-${d}`;
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addMonths(iso: string, months: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

const near = (a: number, b: number, tol = 2) => Math.abs(a - b) <= tol;

const FEE = /\b(shipping|postage|courier|handling|s&h|deliver(y|ies)|surcharge|fees?)\b/i;

/** Shipping and fees listed among the things bought, when the subtotal shows they aren't: it's of the other lines, and with these on top the total is right. */
function feesAmong(items: readonly DerivedItem[], d: Pick<Derived, "subtotalCents" | "taxCents" | "tipCents" | "discountCents" | "totalCents">): DerivedItem[] {
  if (d.subtotalCents === null || d.totalCents === null) return [];
  const fees = items.filter((i) => i.totalCents > 0 && !i.returned && FEE.test(`${i.description} ${i.normalizedName ?? ""}`));
  const sum = (list: readonly DerivedItem[]) => list.reduce((s, i) => s + i.totalCents, 0);
  const total = d.subtotalCents + (d.taxCents ?? 0) + (d.tipCents ?? 0) + sum(fees);
  const onTop = near(sum(items) - sum(fees), d.subtotalCents) && (near(total, d.totalCents) || near(total - (d.discountCents ?? 0), d.totalCents));
  return onTop && fees.length < items.length ? fees : [];
}

export function deriveExtraction(
  x: Extraction,
  ctx: { categoryIdBySlug: Map<string, string>; today: string; confidenceThreshold?: number },
): Derived {
  const reasons = new Set<ReviewReason>();
  const cat = (slug: string | null | undefined) => (slug ? (ctx.categoryIdBySlug.get(slug) ?? null) : null);
  const tax = (t: string | null | undefined) => (isTaxType(t) ? t : null);

  const purchaseDate = validDate(x.purchase_date);
  const time = x.purchase_time && /^\d{1,2}:\d{2}$/.test(x.purchase_time) ? x.purchase_time.padStart(5, "0") : null;

  const lines = x.line_items.filter((li) => li.description?.trim());
  // Whatever sign it was read with: money that comes back is negative.
  const allBack = lines.length > 0 && lines.every((li) => li.returned);
  const back = (n: number | null) => (allBack && n !== null ? -Math.abs(n) : n);

  let items: DerivedItem[] = lines
    .map((li, i) => ({
      position: i,
      description: li.description.trim().slice(0, 300),
      normalizedName: li.name?.trim() || null,
      product: li.product?.trim().slice(0, 120) || null,
      size: li.size && li.size > 0 && li.size_unit ? li.size : null,
      unit: li.size && li.size > 0 ? li.size_unit : null,
      quantity: li.quantity && li.quantity > 0 ? li.quantity : 1,
      unitPriceCents: toCents(li.unit_price),
      totalCents: li.returned ? -Math.abs(toCents(li.total) ?? 0) : (toCents(li.total) ?? 0),
      categoryId: cat(li.category),
      taxType: tax(li.tax_type),
      warrantyMonths: !li.returned && li.warranty_months && li.warranty_months > 0 && li.warranty_months <= 120 ? Math.round(li.warranty_months) : null,
      returned: li.returned,
    }));

  const d: Derived = {
    merchantName: x.merchant_name?.trim() || null,
    merchantAddress: x.merchant_address?.trim() || null,
    purchaseDate,
    purchaseTime: time,
    subtotalCents: back(toCents(x.subtotal)),
    taxCents: back(toCents(x.tax)),
    tipCents: toCents(x.tip),
    feesCents: back(toCents(x.fees)) || null,
    discountCents: x.discount !== null && x.discount !== undefined ? Math.abs(toCents(x.discount) ?? 0) : null,
    totalCents: back(toCents(x.total)),
    currency: (x.currency || "USD").toUpperCase().slice(0, 3),
    paymentMethod: x.payment_method ?? null,
    cardBrand: x.card_brand?.trim() || null,
    cardLast4: x.card_last4 && /^\d{4}$/.test(x.card_last4.trim()) ? x.card_last4.trim() : null,
    categoryId: cat(x.category),
    taxType: tax(x.tax_type),
    // A return can't be returned: the policy on it is for next time.
    returnBy: allBack ? null : validDate(x.return_by) ?? (purchaseDate && x.return_days && x.return_days > 0 && x.return_days <= 730 ? addDays(purchaseDate, Math.round(x.return_days)) : null),
    returnPolicy: x.return_policy?.trim().slice(0, 500) || null,
    confidence: Math.max(0, Math.min(1, Number.isFinite(x.confidence) ? x.confidence : 0)),
    issues: (x.issues ?? []).map((s) => s.slice(0, 500)).slice(0, 10),
    items,
    reasons: [],
  };

  const fees = feesAmong(items, d);
  if (fees.length) {
    d.feesCents ??= fees.reduce((s, i) => s + i.totalCents, 0);
    items = items.filter((i) => !fees.includes(i)).map((i, position) => ({ ...i, position }));
    d.items = items;
  }

  if (!x.is_receipt) {
    // Nothing else is worth saying about a photo of the cat.
    d.reasons = ["not_a_receipt"];
    return d;
  }
  if (x.several_receipts) reasons.add("several_receipts");
  if (d.totalCents === null) reasons.add("missing_total");
  if (!d.purchaseDate) reasons.add("missing_date");
  else if (d.purchaseDate > addDays(ctx.today, 1)) reasons.add("future_date");
  else if (d.purchaseDate < addDays(ctx.today, -3 * 365)) reasons.add("old_date");
  if (d.currency !== "USD") reasons.add("foreign_currency");
  // "unknown_category" is decided by the caller AFTER household rules run.
  if (d.confidence < (ctx.confidenceThreshold ?? 0.75)) reasons.add("low_confidence");

  // Header arithmetic. Receipts disagree on whether "subtotal" is before or
  // after discounts, so accept either reading.
  if (d.subtotalCents !== null && d.totalCents !== null) {
    // Fees usually come on top of the subtotal, but some print it with them in it.
    const bases = [0, d.feesCents ?? 0].map((f) => d.subtotalCents! + (d.taxCents ?? 0) + (d.tipCents ?? 0) + f);
    const ok = bases.some((base) => near(base, d.totalCents!) || (d.discountCents !== null && near(base - d.discountCents, d.totalCents!)));
    if (!ok) reasons.add("totals_mismatch");
  }

  // Line items should add up to the subtotal (or total minus tax/tip).
  if (items.length > 0) {
    const sum = items.reduce((s, i) => s + i.totalCents, 0);
    const goods = d.totalCents !== null ? d.totalCents - (d.taxCents ?? 0) - (d.tipCents ?? 0) - (d.feesCents ?? 0) : null;
    const targets = [
      d.subtotalCents,
      d.subtotalCents !== null && d.discountCents !== null ? d.subtotalCents - d.discountCents : null,
      d.subtotalCents !== null && d.feesCents !== null ? d.subtotalCents - d.feesCents : null,
      goods,
      goods !== null && d.discountCents !== null ? goods + d.discountCents : null,
    ].filter((t): t is number => t !== null);
    if (targets.length && !targets.some((t) => Math.abs(sum - t) <= Math.max(100, Math.round(Math.abs(t) * 0.02)))) {
      reasons.add("items_mismatch");
    }
  }

  d.reasons = [...reasons];
  return d;
}

export function statusFor(reasons: readonly string[]): "filed" | "needs_review" {
  return reasons.length === 0 ? "filed" : "needs_review";
}

/**
 * Bought for someone else, and only assumed to be paid by whoever added it:
 * once it's read, the holder of the card on it paid. With no payer at all it
 * stays that way. Then it's between people who pay together, and nobody should
 * owe for it because of a card.
 */
export const payerIsAGuess = (x: { extractedAt: Date | null; paidById: string | null; uploadedById: string | null }): boolean => !x.extractedAt && x.paidById !== null && x.paidById === x.uploadedById;
