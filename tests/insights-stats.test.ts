import { describe, expect, it } from "vitest";
import { computeMonthStats, type StatsInput } from "@/lib/insights/stats";
import type { Allocation } from "@/lib/spending/allocate";

const cats = [
  { id: "food", parentId: null, name: "Groceries", icon: "shopping-cart", color: "#16a34a" },
  { id: "club", parentId: "food", name: "Warehouse club", icon: "shopping-cart", color: "#16a34a" },
  { id: "home", parentId: null, name: "Home", icon: "house", color: "#2563eb" },
  { id: "subs", parentId: null, name: "Subscriptions", icon: "repeat", color: "#7c3aed" },
];

let n = 0;
function a(date: string, cents: number, merchantId: string | null, categoryId: string | null, receiptId = `r${++n}`): Allocation {
  return { receiptId, date, ownerId: null, categoryId, cents, merchantId, merchantName: merchantId ? merchantId.toUpperCase() : null };
}

function input(over: Partial<StatsInput>): StatsInput {
  return { month: "2026-11", current: [], previous: [], history: [], categories: cats, budgets: [], series: [], ...over };
}

describe("monthly stats", () => {
  it("totals by top-level category against last month and budgets", () => {
    const previous = [a("2026-10-03", 5000, "tj", "food"), a("2026-10-09", 2000, null, null)];
    const s = computeMonthStats(
      input({
        current: [a("2026-11-02", 6000, "tj", "food"), a("2026-11-10", 4000, "costco", "club"), a("2026-11-12", 1500, "hd", "home")],
        previous,
        history: previous,
        budgets: [
          { categoryId: null, amountCents: 50000 },
          { categoryId: "food", amountCents: 12000 },
        ],
      }),
    );
    expect(s.totalCents).toBe(11500);
    expect(s.prevTotalCents).toBe(7000);
    expect(s.receiptCount).toBe(3);
    expect(s.overallBudgetCents).toBe(50000);
    expect(s.categories.map((c) => [c.name, c.cents, c.prevCents, c.budgetCents])).toEqual([
      ["Groceries", 10000, 5000, 12000],
      ["Home", 1500, 0, null],
      ["Uncategorized", 0, 2000, null],
    ]);
  });

  it("counts a receipt split across categories once", () => {
    const s = computeMonthStats(input({ current: [a("2026-11-02", 3000, "tj", "food", "split"), a("2026-11-02", 1000, "tj", "home", "split")] }));
    expect(s.receiptCount).toBe(1);
    expect(s.totalCents).toBe(4000);
  });

  it("flags a receipt far above the store's usual", () => {
    const history = ["2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01"].map((d) => a(d, 8000, "tj", "food"));
    const s = computeMonthStats(input({ history, current: [a("2026-11-05", 25000, "tj", "food", "big"), a("2026-11-20", 9000, "tj", "food")] }));
    expect(s.unusual).toEqual([{ receiptId: "big", merchant: "TJ", date: "2026-11-05", cents: 25000, typicalCents: 8000, basis: "merchant", categoryName: null }]);
  });

  it("compares a new store with its category, and ignores small amounts", () => {
    const history = [1000, 1200, 1500, 900, 1100].map((c, i) => a(`2026-0${5 + i}-10`, c, `s${i}`, "home"));
    const s = computeMonthStats(input({ history, current: [a("2026-11-05", 9000, "newstore", "home", "new"), a("2026-11-06", 5000, "other", "home")] }));
    expect(s.unusual.map((u) => [u.receiptId, u.basis, u.typicalCents, u.categoryName])).toEqual([["new", "category", 1100, "Home"]]);
  });

  it("notes bill changes and a monthly charge that didn't come", () => {
    const series = [
      { merchantId: "netflix", merchantName: "Netflix", cadence: "monthly", isSubscription: true },
      { merchantId: "gym", merchantName: "Gym", cadence: "monthly", isSubscription: true },
      { merchantId: "power", merchantName: "Power Co", cadence: "monthly", isSubscription: false },
    ];
    const previous = [a("2026-10-15", 1549, "netflix", "subs"), a("2026-10-01", 3000, "gym", "subs"), a("2026-10-20", 9000, "power", "home")];
    const s = computeMonthStats(
      input({ series, previous, history: previous, current: [a("2026-11-15", 1799, "netflix", "subs"), a("2026-11-20", 9200, "power", "home")] }),
    );
    expect(s.billChanges).toEqual([
      { merchant: "Netflix", kind: "changed", fromCents: 1549, toCents: 1799, subscription: true },
      { merchant: "Gym", kind: "missed", fromCents: 3000, toCents: null, subscription: true },
    ]);
    // Recurring charges are never "unusual purchases".
    expect(s.unusual).toEqual([]);
  });
});
