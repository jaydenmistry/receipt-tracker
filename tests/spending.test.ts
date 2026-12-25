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

describe("money coming back", () => {
  const by = (over: Partial<SpendReceipt>) => allocate(r(over)).map((a) => [a.categoryId, a.cents]);
  it("comes off each category it was spent in", () => {
    expect(by({ totalCents: -5_350, items: [{ categoryId: "home", totalCents: -3_000, returned: true }, { categoryId: "clothes", totalCents: -2_000, returned: true }] })).toEqual([["home", -3_210], ["clothes", -2_140]]);
  });
  it("lowers one category and raises another in an exchange, tax included", () => {
    const parts = by({ totalCents: 2_688, items: [{ categoryId: "home", totalCents: -3_999, returned: true }, { categoryId: "clothes", totalCents: 6_499 }] });
    expect(parts).toEqual([["home", -4_300], ["clothes", 6_988]]);
    expect(parts.reduce((s, [, c]) => s + Number(c), 0)).toBe(2_688);
    expect(by({ totalCents: 0, items: [{ categoryId: "home", totalCents: -2_000, returned: true }, { categoryId: "clothes", totalCents: 2_000 }] })).toEqual([["home", -2_000], ["clothes", 2_000]]);
  });
  it("still keeps a big coupon with the rest of its receipt", () => {
    expect(by({ totalCents: 1_000, categoryId: "groceries", items: [{ categoryId: "groceries", totalCents: 1_500 }, { categoryId: "home", totalCents: -500 }] })).toEqual([["groceries", 1_000]]);
  });
});

describe("allocating a split receipt", () => {
  const people = (...who: string[]) => who.map((w) => ({ who: w, cents: null }));
  const items = [
    { categoryId: "groceries", totalCents: 6_000, who: ["u:u2"] },
    { categoryId: "pharmacy", totalCents: 4_000, who: ["u:u1", "c:friend"] },
  ];
  const split = (mode: "even" | "item", ...who: string[]) => ({ payer: "u:u1", mode, people: people(...who), outside: new Set(["c:friend"]) });
  const by = (a: ReturnType<typeof allocate>) => a.map((x) => [x.ownerId, x.categoryId, x.cents]);
  it("gives everyone their part of each category, and leaves friends out", () => {
    expect(by(allocate(r({ totalCents: 9_000, items, split: split("even", "u:u1", "c:mom", "c:friend") })))).toEqual([
      ["u1", "groceries", 1_800],
      ["u1", "pharmacy", 1_200],
      ["mom", "groceries", 1_800],
      ["mom", "pharmacy", 1_200],
    ]);
    expect(allocate(r({ split: split("even", "c:friend") }))).toEqual([]);
  });
  it("by item, puts someone's share in the categories of their own items", () => {
    expect(by(allocate(r({ totalCents: 11_000, items, split: split("item", "u:u1", "u:u2", "c:friend") })))).toEqual([
      ["u1", "pharmacy", 2_200],
      ["u2", "groceries", 6_600],
    ]);
  });
  it("counts what someone covers as theirs, in the categories of what was bought", () => {
    const covered = (mode: "even" | "item", ...who: string[]) => ({ ...split(mode, ...who), people: people(...who).map((x) => (x.who === "u:u1" ? { ...x, coveredBy: ["u:u2", "c:mom"] } : x)) });
    expect(by(allocate(r({ totalCents: 10_001, split: covered("even", "u:u1") })))).toEqual([
      ["u2", "groceries", 5_001],
      ["mom", "groceries", 5_000],
    ]);
    expect(by(allocate(r({ totalCents: 11_000, items, split: covered("item", "u:u1", "u:u2", "c:friend") })))).toEqual([
      ["u2", "pharmacy", 1_100],
      ["mom", "pharmacy", 1_100],
      ["u2", "groceries", 6_600],
    ]);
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
