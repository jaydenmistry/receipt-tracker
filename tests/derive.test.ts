import { describe, expect, it } from "vitest";
import type { Extraction } from "@/lib/ai/schema";
import { addMonths, deriveExtraction, statusFor, validDate } from "@/lib/receipts/derive";

const base: Extraction = {
  is_receipt: true,
  several_receipts: false,
  merchant_name: "Trader Joe's",
  merchant_address: null,
  purchase_date: "2026-12-14",
  purchase_time: "18:42",
  currency: "USD",
  subtotal: 43.91,
  tax: 2.13,
  tip: null,
  discount: null,
  total: 46.04,
  payment_method: "card",
  card_brand: "Visa",
  card_last4: "4417",
  category: "groceries",
  tax_type: null,
  line_items: [
    { description: "BANANAS", name: null, product: null, size: null, size_unit: null, quantity: null, unit_price: null, total: 1.99, category: "groceries", tax_type: null, warranty_months: null, returned: false },
    { description: "STUFF", name: null, product: null, size: null, size_unit: null, quantity: 1, unit_price: null, total: 41.92, category: "groceries", tax_type: null, warranty_months: null, returned: false },
  ],
  return_days: 30,
  return_by: null,
  return_policy: null,
  original_date: null,
  confidence: 0.95,
  issues: [],
};
const ctx = { categoryIdBySlug: new Map([["groceries", "cat-g"]]), today: "2026-12-20" };

describe("deriveExtraction", () => {
  it("files a clean receipt", () => {
    const d = deriveExtraction(base, ctx);
    expect(d.reasons).toEqual([]);
    expect(statusFor(d.reasons)).toBe("filed");
    expect(d.totalCents).toBe(4604);
    expect(d.categoryId).toBe("cat-g");
    expect(d.returnBy).toBe("2027-01-13");
  });
  it("reads money coming back as negative, however it was printed", () => {
    const back = (total: number) => ({ ...base.line_items[0]!, total, returned: true, warranty_months: 12 });
    const d = deriveExtraction({ ...base, subtotal: 44.99, tax: 3.37, total: 48.36, line_items: [back(25), back(19.99)] }, ctx);
    expect(d).toMatchObject({ subtotalCents: -4499, taxCents: -337, totalCents: -4836, returnBy: null, reasons: [] });
    expect(d.items.map((i) => [i.totalCents, i.returned, i.warrantyMonths])).toEqual([[-2500, true, null], [-1999, true, null]]);
  });
  it("only turns round what was given back in an exchange", () => {
    const d = deriveExtraction({ ...base, subtotal: 25, tax: 1.88, total: 26.88, line_items: [{ ...base.line_items[0]!, total: 39.99, returned: true }, { ...base.line_items[1]!, total: 64.99 }] }, ctx);
    expect(d).toMatchObject({ totalCents: 2688, taxCents: 188, reasons: [] });
    expect(d.items.map((i) => i.totalCents)).toEqual([-3999, 6499]);
  });
  it("flags arithmetic that doesn't add up", () => {
    const d = deriveExtraction({ ...base, total: 50 }, ctx);
    expect(d.reasons).toContain("totals_mismatch");
  });
  it("accepts subtotal-before-discount receipts", () => {
    const d = deriveExtraction({ ...base, subtotal: 48.91, discount: 5, line_items: [] }, ctx);
    expect(d.reasons).not.toContain("totals_mismatch");
  });
  it("flags item sums far from the subtotal", () => {
    const d = deriveExtraction({ ...base, line_items: [base.line_items[0]!] }, ctx);
    expect(d.reasons).toContain("items_mismatch");
  });
  it("flags missing, future and invalid dates", () => {
    expect(deriveExtraction({ ...base, purchase_date: null }, ctx).reasons).toContain("missing_date");
    expect(deriveExtraction({ ...base, purchase_date: "2027-03-01" }, ctx).reasons).toContain("future_date");
    expect(deriveExtraction({ ...base, purchase_date: "2026-02-30" }, ctx).reasons).toContain("missing_date");
  });
  it("flags low confidence and non-receipts", () => {
    expect(deriveExtraction({ ...base, confidence: 0.4 }, ctx).reasons).toContain("low_confidence");
    expect(deriveExtraction({ ...base, several_receipts: true }, ctx).reasons).toEqual(["several_receipts"]);
    expect(deriveExtraction({ ...base, is_receipt: false, total: null, purchase_date: null }, ctx).reasons).toEqual(["not_a_receipt"]);
  });
  it("rejects junk card digits", () => {
    expect(deriveExtraction({ ...base, card_last4: "44X7" }, ctx).cardLast4).toBeNull();
  });
});

describe("dates", () => {
  it("validates and adds months at month ends", () => {
    expect(validDate("2026-13-01")).toBeNull();
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-14", 12)).toBe("2027-12-14");
  });
});
