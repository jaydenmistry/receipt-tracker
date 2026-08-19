import { describe, expect, it } from "vitest";
import { allocate, monthEnd, monthsBetween, shiftMonth, spentInCategory, splitProportionally, topLevelOf, type SpendReceipt } from "@/lib/spending/allocate";

const r = (over: Partial<SpendReceipt>): SpendReceipt => ({
  id: "r1",
  date: "2026-12-14",
  ownerId: "u1",
  categoryId: "groceries",
  totalCents: 10_000,
  merchantId: null,
  merchantName: null,
  items: [],
  ...over,
});

describe("splitProportionally", () => {
  it("adds up exactly", () => {
    const parts = splitProportionally(1000, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(parts).toEqual([334, 333, 333]);
  });
  it("handles refunds", () => {
    expect(splitProportionally(-1000, [3, 1])).toEqual([-750, -250]);
  });
});

describe("allocate", () => {
  it("puts an itemless receipt in its category", () => {
    expect(allocate(r({}))).toMatchObject([{ categoryId: "groceries", cents: 10_000 }]);
  });
  it("splits the total (with tax) across item categories", () => {
    const a = allocate(
      r({
        totalCents: 11_000,
        items: [
          { categoryId: "groceries", totalCents: 6_000 },
          { categoryId: "pharmacy", totalCents: 4_000 },
          { categoryId: null, totalCents: 0 },
        ],
      }),
    );
    expect(a).toEqual(expect.arrayContaining([expect.objectContaining({ categoryId: "groceries", cents: 6_600 }), expect.objectContaining({ categoryId: "pharmacy", cents: 4_400 })]));
    expect(a.reduce((s, x) => s + x.cents, 0)).toBe(11_000);
  });
  it("falls back when a bucket goes negative", () => {
    const a = allocate(r({ items: [{ categoryId: "a", totalCents: 500 }, { categoryId: "b", totalCents: -800 }] }));
    expect(a).toHaveLength(1);
  });
});

describe("categories and months", () => {
  const top = topLevelOf([
    { id: "food", parentId: null },
    { id: "groceries", parentId: "food" },
  ]);
  it("rolls children up", () => {
    expect(top("groceries")).toBe("food");
    expect(top("food")).toBe("food");
    const allocs = allocate(r({}));
    expect(spentInCategory(allocs, "food", top)).toBe(10_000);
    expect(spentInCategory(allocs, null, top)).toBe(10_000);
  });
  it("walks months", () => {
    expect(monthsBetween("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(monthEnd("2028-02")).toBe("2028-02-29");
  });
});
