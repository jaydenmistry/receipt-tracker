/** Human wording for review reasons. Client-safe. */
export const REVIEW_REASON_LABELS: Record<string, string> = {
  not_a_receipt: "Doesn't look like a receipt",
  several_receipts: "Looks like several receipts in one photo",
  missing_total: "Couldn't find the total",
  missing_date: "Couldn't find the date",
  future_date: "Date is in the future",
  old_date: "Date is more than 3 years ago",
  totals_mismatch: "Subtotal, tax and total don't add up",
  items_mismatch: "Line items don't add up to the subtotal",
  low_confidence: "Claude wasn't sure about this one",
  unknown_category: "No category picked",
  possible_duplicate: "Might be a duplicate",
  ocr_only: "Read with local OCR only; check the numbers",
  ai_failed: "Claude couldn't read it",
  foreign_currency: "Not in US dollars",
  check_date: "Check the date",
};

/** Fields a reason casts doubt on, so the editor and the review stack can point at them. */
export type ReviewField = "merchantName" | "purchaseDate" | "subtotal" | "tax" | "total" | "items" | "categoryId";

const REASON_FIELDS: Record<string, ReviewField[]> = {
  missing_total: ["total"],
  missing_date: ["purchaseDate"],
  future_date: ["purchaseDate"],
  old_date: ["purchaseDate"],
  check_date: ["purchaseDate"],
  totals_mismatch: ["subtotal", "tax", "total"],
  items_mismatch: ["items"],
  unknown_category: ["categoryId"],
  ocr_only: ["merchantName", "purchaseDate", "subtotal", "tax", "total"],
};

export function doubtedFields(reasons: readonly string[]): ReadonlySet<string> {
  return new Set(reasons.flatMap((r) => REASON_FIELDS[r] ?? []));
}

export function reasonLabel(r: string): string {
  return REVIEW_REASON_LABELS[r] ?? r.replace(/_/g, " ");
}

export const STATUS_LABELS: Record<string, string> = {
  processing: "Reading…",
  needs_review: "Needs review",
  filed: "Filed",
  failed: "Failed",
};
