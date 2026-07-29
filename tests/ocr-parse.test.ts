import { describe, expect, it } from "vitest";
import { findDate, parseOcrText } from "@/lib/ocr-parse";

const sample = `TRADER JOE'S
1200 Ponce de Leon Ave NE
Atlanta, GA 30306
BANANAS ORGANIC        1.99
SOURDOUGH BREAD        6.58
SUBTOTAL              43.91
TAX                    2.13
TOTAL                 46.04
VISA ************4417 46.04
12/14/2026  6:42 PM`;

describe("parseOcrText", () => {
  it("pulls the header fields", () => {
    const p = parseOcrText(sample);
    expect(p.merchantName).toBe("TRADER JOE'S");
    expect(p.totalCents).toBe(4604);
    expect(p.subtotalCents).toBe(4391);
    expect(p.taxCents).toBe(213);
    expect(p.purchaseDate).toBe("2026-12-14");
    expect(p.cardLast4).toBe("4417");
  });
  it("reads several date formats", () => {
    expect(findDate("Date: 2026-03-05")).toBe("2026-03-05");
    expect(findDate("03/05/26 10:11")).toBe("2026-03-05");
    expect(findDate("Mar 5, 2026")).toBe("2026-03-05");
    expect(findDate("5 March 2026")).toBe("2026-03-05");
    expect(findDate("no date here")).toBeNull();
  });
});
