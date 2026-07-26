import { describe, expect, it } from "vitest";
import { applyRules, itemKeyword, type Rule } from "@/lib/rules";

const rules: Rule[] = [
  { id: "r1", matchType: "merchant", pattern: "target", categoryId: "household", taxType: null },
  { id: "r2", matchType: "item", pattern: "ink", categoryId: "office", taxType: null },
  { id: "r3", matchType: "item", pattern: "printer ink", categoryId: "business", taxType: "business" },
];

describe("applyRules", () => {
  it("merchant rule overrides the receipt category and fills blank items", () => {
    const t = { merchantKey: "target", categoryId: "groceries", taxType: null, items: [{ description: "PAPER TOWELS", name: null, categoryId: null, taxType: null }] };
    const out = applyRules(t, rules);
    expect(t.categoryId).toBe("household");
    expect(t.items[0]!.categoryId).toBe("household");
    expect(out.applied).toContain("r1");
  });
  it("longest item keyword wins", () => {
    const t = { merchantKey: "staples", categoryId: null, taxType: null, items: [{ description: "HP PRINTER INK 64XL", name: null, categoryId: "x", taxType: null }] };
    applyRules(t, rules);
    expect(t.items[0]!.categoryId).toBe("business");
    expect(t.items[0]!.taxType).toBe("business");
  });
  it("extracts a stable keyword", () => {
    expect(itemKeyword("GV 2% MILK 1 GAL")).toBe("milk");
    expect(itemKeyword("ADVIL 200MG 100CT")).toBe("advil");
  });
});
