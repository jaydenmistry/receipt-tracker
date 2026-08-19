import { describe, expect, it } from "vitest";
import { detectSeries, monthlyCost } from "@/lib/spending/recurring";

const monthly = (amounts: number[], start = "2026-06-03") =>
  amounts.map((cents, i) => {
    const d = new Date(`${start}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + i);
    return { date: d.toISOString().slice(0, 10), cents };
  });

describe("detectSeries", () => {
  it("finds a monthly subscription", () => {
    const s = detectSeries(monthly([1599, 1599, 1599, 1599, 1599, 1599, 1599]), "2026-12-20");
    expect(s).toMatchObject({ cadence: "monthly", isSubscription: true, avgAmountCents: 1599, nextExpected: "2027-01-03" });
  });
  it("finds a recurring but varying bill", () => {
    const s = detectSeries(monthly([8210, 9433, 7702, 11020, 8890, 9900, 10450]), "2026-12-20");
    expect(s).toMatchObject({ cadence: "monthly", isSubscription: false });
  });
  it("ignores irregular shopping", () => {
    const s = detectSeries(
      ["2026-01-02", "2026-01-09", "2026-03-30", "2026-04-02", "2026-07-15", "2026-11-30"].map((date) => ({ date, cents: 5000 })),
      "2026-12-20",
    );
    expect(s).toBeNull();
  });
  it("drops series that stopped", () => {
    expect(detectSeries(monthly([999, 999, 999, 999], "2026-01-05"), "2026-12-20")).toBeNull();
  });
  it("estimates a monthly cost", () => {
    expect(monthlyCost({ cadence: "yearly", avgAmountCents: 12_000 })).toBe(1_000);
  });
});
