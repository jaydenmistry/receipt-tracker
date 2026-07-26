import { describe, expect, it } from "vitest";
import { centsToInput, formatDate, money, parseMoney } from "@/lib/format";

describe("money", () => {
  it("parses common inputs", () => {
    expect(parseMoney("12.34")).toBe(1234);
    expect(parseMoney("$1,234.5")).toBe(123450);
    expect(parseMoney("(3.00)")).toBe(-300);
    expect(parseMoney("-0.99")).toBe(-99);
    expect(parseMoney("7")).toBe(700);
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("abc")).toBeNull();
    expect(parseMoney("1.234")).toBeNull();
  });
  it("round-trips through the input format", () => {
    for (const c of [0, 5, 99, 100, 123456, -250]) expect(parseMoney(centsToInput(c))).toBe(c);
  });
  it("formats", () => {
    expect(money(123456)).toBe("$1,234.56");
    expect(money(null)).toBe("—");
    expect(money(150000, { whole: true })).toBe("$1,500");
  });
  it("formats dates without timezone drift", () => {
    expect(formatDate("2026-01-01")).toBe("Jan 1, 2026");
  });
});
