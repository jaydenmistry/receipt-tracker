import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { closesOn, evenlyWith, keptOf, movedTo, nth, opensOn } from "@/lib/bank/statements";
import { buildStatementPdf, statementFile } from "@/lib/exports/statement";

describe("which statement a charge is on", () => {
  it("goes by the first closing day from when it posted", () => {
    expect(closesOn("2026-12-02", 2)).toBe("2026-12-02");
    expect(closesOn("2026-12-03", 2)).toBe("2027-01-02");
    expect(closesOn("2026-11-03", 2)).toBe("2026-12-02");
    expect([opensOn("2026-12-02", 2), opensOn("2027-01-02", 2)]).toEqual(["2026-11-03", "2026-12-03"]);
  });
  it("closes on the last day of a month that's too short", () => {
    expect([closesOn("2026-02-10", 31), closesOn("2028-02-29", 30), closesOn("2026-04-30", 31)]).toEqual(["2026-02-28", "2028-02-29", "2026-04-30"]);
    expect(closesOn("2026-03-01", 31)).toBe("2026-03-31");
    expect([opensOn("2026-03-31", 31), opensOn("2026-02-28", 31)]).toEqual(["2026-03-01", "2026-02-01"]);
  });
  it("has every day on exactly one statement", () => {
    for (const day of [1, 2, 15, 28, 29, 30, 31]) {
      let closes = closesOn("2026-01-01", day);
      for (let d = Date.UTC(2026, 0, 1); d < Date.UTC(2028, 3, 1); d += 86_400_000) {
        const iso = new Date(d).toISOString().slice(0, 10);
        const now = closesOn(iso, day);
        expect(iso >= opensOn(now, day) && iso <= now).toBe(true);
        // The next one starts the day after.
        if (now !== closes) expect(opensOn(now, day)).toBe(iso);
        closes = now;
      }
    }
  });
  it("keeps what was paid with the nearest statement when the day changes, never two on one", () => {
    expect([movedTo("2026-03-02", 2, 5), movedTo("2026-03-31", 31, 2), movedTo("2026-01-01", 1, 28)]).toEqual(["2026-03-05", "2026-04-02", "2025-12-28"]);
    for (const [from, to] of [[1, 16], [31, 2], [2, 31], [15, 30]] as const) {
      const months = Array.from({ length: 24 }, (_, i) => closesOn(`${2026 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`, from));
      expect(new Set(months.map((c) => movedTo(c, from, to))).size).toBe(24);
    }
  });
  it("says the day", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(nth)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "31st"]);
  });
});

describe("how much of a charge isn't paid back", () => {
  it("is what they said, or else what others owe already, and never more than the charge", () => {
    expect([keptOf(6000, null), keptOf(6000, null, 4000), keptOf(6000, 0, 4000), keptOf(6000, 6000, 4000)]).toEqual([0, 4000, 0, 6000]);
    expect([keptOf(6000, 9000), keptOf(6000, -5)]).toEqual([6000, 0]);
    // A refund: the money that comes back is negative, and so is what they keep of it.
    expect([keptOf(-6000, null), keptOf(-6000, -6000), keptOf(-6000, null, -4000), keptOf(-6000, 500)]).toEqual([0, -6000, -4000, 0]);
  });
  it("leaves the odd cent with whoever paid", () => {
    expect([evenlyWith(10_000, 3), evenlyWith(6000, 3), evenlyWith(101, 2)]).toEqual([6666, 4000, 50]);
  });
});

describe("the PDF to pass on", () => {
  const lines = [
    { date: "2026-11-20", store: "Fjord Dinner", cents: 6000, kept: 4000 },
    { date: "2026-11-05", store: "Campus Books", cents: 2461, kept: 0 },
    { date: "2026-11-18", store: "Nordic Air", cents: 31_240, kept: 31_240 },
    { date: "2026-11-28", store: "Campus Books", cents: -461, kept: 0 },
  ];
  it("has only what's asked for, oldest first", async () => {
    const pdf = await buildStatementPdf({ card: "Blue Visa", opens: "2026-11-03", closes: "2026-12-02", lines });
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(pdf)), { mergePages: true });
    expect(text).toContain("$40.00 to pay back"); // 20.00 + 24.61 - 4.61
    expect(text).toContain("Blue Visa, Nov 3, 2026 to Dec 2, 2026");
    expect(text.indexOf("$24.61")).toBeLessThan(text.indexOf("$20.00"));
    expect(text).toContain("-$4.61");
    // Nothing about the rest: not a charge that's left out, not what one came to in all.
    for (const secret of ["Nordic", "312.40", "60.00", "left out", "charged", "397"]) expect(text.toLowerCase()).not.toContain(secret.toLowerCase());
    expect(pdf.toString("latin1")).not.toContain("Nordic");
  });
  it("has a name to find it by", () => {
    expect([statementFile("Blue Visa", "2026-12-02"), statementFile("  é/..", "2026-12-02")]).toEqual(["blue-visa-2026-12-02.pdf", "e-2026-12-02.pdf"]);
    expect(statementFile("卡", "2026-12-02")).toBe("card-2026-12-02.pdf");
  });
});
