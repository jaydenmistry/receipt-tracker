/**
 * One question at a time about a receipt that wasn't clear, instead of the
 * whole editor. Pure and client-safe: the page and the server work out the
 * same next question.
 */

export type Question =
  | { kind: "receipt" }
  /** One photo of several: they can be cut apart. */
  | { kind: "several" }
  | { kind: "duplicate" }
  /** `confirm`: there's an amount to say yes to. */
  | { kind: "total"; confirm: boolean }
  /** `keep`: the date is old rather than impossible, so it may be right. */
  | { kind: "date"; keep: boolean }
  /** A return, and more than one purchase it could be from. */
  | { kind: "purchase" }
  | { kind: "category" };

export type Answer =
  /** Yes, it's a receipt. */
  | { kind: "receipt" }
  /** No, just one. */
  | { kind: "several" }
  /** No, not the same one. */
  | { kind: "duplicate" }
  | { kind: "total"; cents: number }
  | { kind: "date"; date: string }
  /** Null: the purchase isn't here. */
  | { kind: "purchase"; receiptId: string | null }
  | { kind: "category"; categoryId: string };

export interface Unclear {
  status: string;
  reasons: readonly string[];
  totalCents: number | null;
  purchaseDate: string | null;
  categoryId: string | null;
  /** The receipt it might be a copy of can be shown. */
  hasOther: boolean;
  /** There are purchases to choose from, for a return. */
  hasPurchases?: boolean;
}

/** Asked at most this many in a row; the rest waits in Review. */
export const MAX_QUESTIONS = 3;

const SETTLES: Record<Answer["kind"], string[]> = {
  receipt: ["not_a_receipt"],
  several: ["several_receipts"],
  duplicate: ["possible_duplicate"],
  total: ["missing_total", "totals_mismatch", "items_mismatch", "low_confidence", "ocr_only"],
  date: ["missing_date", "future_date", "old_date", "check_date"],
  purchase: ["which_purchase"],
  category: ["unknown_category"],
};
/** Needs the full editor: there's no single question to ask. */
const EDITOR = ["foreign_currency", "ai_failed"];

/** What's still to ask, most important first. Empty: nothing a question can settle. */
export function questionsFor(x: Unclear): Question[] {
  if (x.status !== "needs_review" || x.reasons.some((r) => EDITOR.includes(r))) return [];
  const has = (kind: Answer["kind"]) => x.reasons.some((r) => SETTLES[kind].includes(r));
  const out: Question[] = [];
  if (has("receipt")) out.push({ kind: "receipt" });
  if (has("several")) out.push({ kind: "several" });
  if (has("duplicate") && x.hasOther) out.push({ kind: "duplicate" });
  if (x.totalCents === null || has("total")) out.push({ kind: "total", confirm: x.totalCents !== null });
  if (x.purchaseDate === null || has("date")) out.push({ kind: "date", keep: x.purchaseDate !== null && !x.reasons.includes("future_date") });
  if (has("purchase") && x.hasPurchases) out.push({ kind: "purchase" });
  if (has("category") && x.categoryId === null) out.push({ kind: "category" });
  return out;
}

/** The receipt after an answer. It's ready to file when `questionsFor` has nothing left. */
export function answered<X extends Unclear>(x: X, a: Answer): X {
  const reasons = x.reasons.filter((r) => !SETTLES[a.kind].includes(r));
  // Read without Claude: the date is as doubtful as the total was.
  if (a.kind === "total" && x.reasons.includes("ocr_only") && x.purchaseDate !== null && !x.reasons.some((r) => SETTLES.date.includes(r))) reasons.push("check_date");
  return {
    ...x,
    reasons,
    ...(a.kind === "total" ? { totalCents: a.cents } : a.kind === "date" ? { purchaseDate: a.date } : a.kind === "category" ? { categoryId: a.categoryId } : a.kind === "duplicate" ? { hasOther: false } : {}),
  };
}
