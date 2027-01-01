import { describe, expect, it } from "vitest";
import type { Extraction } from "@/lib/ai/schema";
import { addMonths, deriveExtraction, payerIsAGuess, statusFor, validDate } from "@/lib/receipts/derive";

const base: Extraction = {
  is_receipt: true,
  return_paper: null,
  several_receipts: false,
  merchant_name: "Trader Joe's",
  merchant_address: null,
  purchase_date: "2026-12-14",
  purchase_time: "18:42",
  currency: "USD",
  subtotal: 43.91,
  tax: 2.13,
  tip: null,
  fees: null,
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
  it("has a place for shipping and fees on top", () => {
    const record = { ...base.line_items[0]!, description: "Vinyl LP", total: 59 };
    const shipping = { ...base.line_items[0]!, description: "Shipping (Media Mail)", total: 7.5 };
    const order = { ...base, subtotal: 59, tax: 5.16, total: 71.66 };
    const want = { feesCents: 750, reasons: [], items: [{ description: "Vinyl LP", position: 0 }] };
    expect(deriveExtraction({ ...order, fees: 7.5, line_items: [record] }, ctx)).toMatchObject(want);
    // Listed among the things bought, with or without being named as well.
    for (const fees of [null, 7.5]) expect(deriveExtraction({ ...order, fees, line_items: [shipping, record] }, ctx)).toMatchObject(want);
    // Without a subtotal, the items are what's left of the total.
    expect(deriveExtraction({ ...order, subtotal: null, fees: 7.5, line_items: [record] }, ctx)).toMatchObject({ feesCents: 750, reasons: [] });
    // Nothing for shipping is nothing to show.
    expect(deriveExtraction({ ...order, fees: 0, total: 64.16, line_items: [record] }, ctx)).toMatchObject({ feesCents: null, reasons: [] });
  });
  it("leaves a fee that's part of the subtotal with the items", () => {
    const fee = (description: string, total: number) => ({ ...base.line_items[0]!, description, total });
    expect(deriveExtraction({ ...base, subtotal: 20, tax: 0, total: 20, line_items: [fee("FEE[BASE]", 20)] }, ctx)).toMatchObject({ feesCents: null, reasons: [], items: [{ totalCents: 2000 }] });
    const bag = deriveExtraction({ ...base, subtotal: 44.01, tax: 2.13, total: 46.14, line_items: [...base.line_items, fee("BAG FEE", 0.1)] }, ctx);
    expect(bag).toMatchObject({ feesCents: null, reasons: [] });
    expect(bag.items).toHaveLength(3);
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

describe("whose card it is", () => {
  const added = { extractedAt: null, uploadedById: "mom" };
  it("says who paid, if that was only assumed", () => {
    expect(payerIsAGuess({ ...added, paidById: "mom" })).toBe(true); // for someone else, picked without a payer
    expect(payerIsAGuess({ ...added, paidById: "kid" })).toBe(false); // said
    expect(payerIsAGuess({ ...added, paidById: "mom", extractedAt: new Date() })).toBe(false); // read before
  });
  it("never makes someone owe for a receipt nobody named a payer for", () => {
    expect(payerIsAGuess({ ...added, paidById: null })).toBe(false);
  });
});
