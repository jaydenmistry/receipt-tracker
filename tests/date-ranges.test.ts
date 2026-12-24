import { describe, expect, it } from "vitest";
import { quickRanges, rangeOf } from "@/lib/date-ranges";

describe("quick dates", () => {
  it("are whole months and years", () => {
    expect(quickRanges("2026-12-24")).toEqual([
      { label: "This month", from: "2026-12-01", to: "2026-12-31" },
      { label: "Last month", from: "2026-11-01", to: "2026-11-30" },
      { label: "This year", from: "2026-01-01", to: "2026-12-31" },
      { label: "Last year", from: "2025-01-01", to: "2025-12-31" },
    ]);
  });
  it("go back over New Year, and know February", () => {
    expect(quickRanges("2027-01-02")[1]).toEqual({ label: "Last month", from: "2026-12-01", to: "2026-12-31" });
    expect(quickRanges("2028-03-31")[1]).toEqual({ label: "Last month", from: "2028-02-01", to: "2028-02-29" });
  });
  it("are recognised again", () => {
    expect(rangeOf("2026-11-01", "2026-11-30", "2026-12-24")?.label).toBe("Last month");
    expect(rangeOf("2026-11-01", "2026-11-29", "2026-12-24")).toBeUndefined();
    expect(rangeOf("", "", "2026-12-24")).toBeUndefined();
  });
});
