import { describe, expect, it, vi } from "vitest";
import type { MonthStats } from "@/lib/insights/stats";

vi.mock("server-only", () => ({}));
const { describeStats, markdownToReport, plainReport, reportToMarkdown } = await import("@/lib/insights");

const stats: MonthStats = {
  month: "2026-11",
  totalCents: 123456,
  prevTotalCents: 100000,
  receiptCount: 31,
  prevReceiptCount: 28,
  overallBudgetCents: 150000,
  categories: [
    { id: "food", name: "Groceries", icon: "shopping-cart", color: "#16a34a", cents: 60000, prevCents: 45000, budgetCents: 50000 },
    { id: "home", name: "Home", icon: "house", color: "#2563eb", cents: 20000, prevCents: 22000, budgetCents: null },
  ],
  unusual: [{ receiptId: "r1", merchant: "Best Buy", date: "2026-11-18", cents: 53490, typicalCents: 4000, basis: "merchant", categoryName: null }],
  billChanges: [
    { merchant: "Netflix", kind: "changed", fromCents: 1549, toCents: 1799, subscription: true },
    { merchant: "Gym", kind: "missed", fromCents: 3000, toCents: null, subscription: true },
  ],
};

describe("monthly report text", () => {
  it("writes the plain fallback from the facts", () => {
    const r = plainReport(stats);
    expect(r.headline).toBe("November 2026: $1,234.56 across 31 receipts");
    expect(r.sections[0]).toEqual({
      title: "Compared with October 2026",
      body: "$1,234.56 in total, 23% more than October 2026 ($1,000.00). The biggest change was Groceries: $600.00, up $150.00. Over budget: Groceries ($600.00 of $500.00).",
    });
    expect(r.sections[1]!.body).toBe("- Best Buy, $534.90 (usually about $40.00)");
    expect(r.sections[2]!.body).toBe("- Netflix went from $15.49 to $17.99\n- No Gym charge this month (usually $30.00)");
  });

  it("round-trips through markdown", () => {
    const r = plainReport(stats);
    expect(markdownToReport(reportToMarkdown(r))).toEqual(r);
  });

  it("gives Claude every fact it may use", () => {
    const d = describeStats(stats);
    expect(d).toContain("Total spent: $1,234.56 over 31 receipts. October 2026: $1,000.00 over 28 receipts.");
    expect(d).toContain("- Groceries: $600.00 / $450.00 / $500.00 (120% used)");
    expect(d).toContain("- Best Buy on 2026-11-18: $534.90; usual receipt at this store is about $40.00");
    expect(d).toContain("- Gym (subscription): usually $30.00 a month, no charge this month");
  });
});
