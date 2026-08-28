import { describe, expect, it } from "vitest";
import { csvCell, dollars, toCsv } from "@/lib/csv";

describe("csv", () => {
  it("quotes and escapes", () => {
    expect(csvCell('Joe\'s "Diner", LLC')).toBe('"Joe\'s ""Diner"", LLC"');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(12.5)).toBe("12.5");
  });
  it("neutralizes formulas", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+1 555")).toBe("'+1 555");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell(-5)).toBe("-5");
  });
  it("builds a file", () => {
    expect(toCsv(["a", "b"], [[1, "x"]])).toBe("\uFEFFa,b\r\n1,x\r\n");
    expect(dollars(1999)).toBe(19.99);
  });
});
