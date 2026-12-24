import { describe, expect, it } from "vitest";
import { type Answer, answered, questionsFor, type Unclear } from "@/lib/questions";

const x = (over: Partial<Unclear> = {}): Unclear => ({ status: "needs_review", reasons: [], totalCents: 4210, purchaseDate: "2026-12-01", categoryId: "c1", hasOther: false, ...over });
const kinds = (u: Unclear) => questionsFor(u).map((q) => q.kind);

describe("what to ask", () => {
  it("asks about the total when Claude wasn't sure or the numbers don't add up", () => {
    for (const r of ["low_confidence", "totals_mismatch", "items_mismatch"]) expect(questionsFor(x({ reasons: [r] }))).toEqual([{ kind: "total", confirm: true }]);
    expect(questionsFor(x({ reasons: ["missing_total"], totalCents: null }))).toEqual([{ kind: "total", confirm: false }]);
  });
  it("asks when, and only offers to keep a date that can be right", () => {
    expect(questionsFor(x({ reasons: ["missing_date"], purchaseDate: null }))).toEqual([{ kind: "date", keep: false }]);
    expect(questionsFor(x({ reasons: ["old_date"] }))).toEqual([{ kind: "date", keep: true }]);
    expect(questionsFor(x({ reasons: ["future_date"] }))).toEqual([{ kind: "date", keep: false }]);
  });
  it("goes from what matters most to least", () => {
    expect(kinds(x({ reasons: ["unknown_category", "missing_date", "low_confidence", "possible_duplicate", "not_a_receipt"], purchaseDate: null, categoryId: null, hasOther: true }))).toEqual(["receipt", "duplicate", "total", "date", "category"]);
  });
  it("asks about several receipts before anything about one of them", () => {
    const u = x({ reasons: ["low_confidence", "several_receipts"] });
    expect(kinds(u)).toEqual(["several", "total"]);
    expect(kinds(answered(u, { kind: "several" }))).toEqual(["total"]);
  });
  it("asks which purchase a return is from, when there are some to choose from", () => {
    const u = x({ reasons: ["which_purchase", "unknown_category"], categoryId: null, totalCents: -2488, hasPurchases: true });
    expect(kinds(u)).toEqual(["purchase", "category"]);
    expect(kinds(answered(u, { kind: "purchase", receiptId: null }))).toEqual(["category"]);
    expect(kinds({ ...u, hasPurchases: false })).toEqual(["category"]);
  });
  it("leaves the hard ones to the full editor", () => {
    expect(questionsFor(x({ reasons: ["foreign_currency", "low_confidence"] }))).toEqual([]);
    expect(questionsFor(x({ status: "failed", reasons: ["ai_failed"], totalCents: null }))).toEqual([]);
    expect(questionsFor(x({ reasons: ["possible_duplicate"] }))).toEqual([]); // the other one is gone
  });
});

describe("answers", () => {
  const all = (u: Unclear, ...as: Answer[]) => as.reduce(answered, u);
  it("one answer is enough when one thing was in doubt", () => {
    expect(kinds(all(x({ reasons: ["low_confidence", "items_mismatch"] }), { kind: "total", cents: 4210 }))).toEqual([]);
  });
  it("keeps the rest of what's in doubt", () => {
    const u = all(x({ reasons: ["missing_total", "unknown_category"], totalCents: null, categoryId: null }), { kind: "total", cents: 999 });
    expect(u).toMatchObject({ totalCents: 999, reasons: ["unknown_category"] });
    expect(kinds(all(u, { kind: "category", categoryId: "c2" }))).toEqual([]);
  });
  it("asks about the date too when the receipt was read without Claude", () => {
    const u = all(x({ reasons: ["ocr_only"] }), { kind: "total", cents: 4210 });
    expect(questionsFor(u)).toEqual([{ kind: "date", keep: true }]);
    expect(kinds(all(u, { kind: "date", date: "2026-12-02" }))).toEqual([]);
  });
  it("saying it isn't a copy doesn't settle anything else", () => {
    expect(kinds(all(x({ reasons: ["possible_duplicate", "low_confidence"], hasOther: true }), { kind: "duplicate" }))).toEqual(["total"]);
  });
});
