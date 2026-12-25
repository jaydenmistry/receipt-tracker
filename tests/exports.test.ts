import { describe, expect, it, vi } from "vitest";
import { colName, excelDate, safeSheetName } from "@/lib/exports/xlsx";

vi.mock("server-only", () => ({}));
const { photoName, safeName } = await import("@/lib/exports/archive");
const { byTaxType, deductibles } = await import("@/lib/exports/summary");
const { yearRange } = await import("@/lib/exports/data");
const { workbookSheets } = await import("@/lib/exports/workbook");

describe("xlsx helpers", () => {
  it("names columns like Excel", () => {
    expect([0, 25, 26, 51, 52, 701, 702].map(colName)).toEqual(["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
  });
  it("turns dates into Excel day numbers", () => {
    expect(excelDate("1900-03-01")).toBe(61);
    expect(excelDate("2026-12-20")).toBe(46376);
    expect(excelDate("not a date")).toBeNull();
  });
  it("keeps sheet names legal and unique", () => {
    const taken = new Set<string>();
    expect(safeSheetName("Items: [a]/b", taken)).toBe("Items   a  b");
    expect(safeSheetName("x".repeat(40), taken)).toHaveLength(31);
    expect(safeSheetName("Receipts", taken)).toBe("Receipts");
    expect(safeSheetName("receipts", taken)).toBe("receipts 2");
  });
});

describe("archive names", () => {
  it("strips characters Windows and macOS refuse", () => {
    expect(safeName('A/B:C*D?"E<F>G|H\\I.  ')).toBe("A B C D E F G H I");
    expect(safeName("   ")).toBe("receipt");
  });
  it("names photos by date, store and amount", () => {
    expect(photoName({ date: "2026-11-18", merchant: "Best Buy", totalCents: 53490 }, 1, 1, ".heic")).toBe("2026-11-18 Best Buy 534.90.heic");
    expect(photoName({ date: "2026-11-18", merchant: null, totalCents: null }, 2, 3, ".jpg")).toBe("2026-11-18 Unknown store p2.jpg");
  });
});

describe("deductible entries", () => {
  const base = { time: null, merchantId: null, address: null, subtotalCents: null, taxCents: null, tipCents: null, feesCents: null, discountCents: null, paymentMethod: null, cardBrand: null, ownerId: null, owner: null, private: false, status: "filed", notes: null, returnBy: null, source: "upload", files: [] };
  const item = (description: string, totalCents: number, taxType: string | null) => ({ description, quantity: 1, unitPriceCents: totalCents, totalCents, categoryId: null, taxType });
  const receipts = [
    { ...base, id: "a", date: "2026-01-02", merchant: "CVS", categoryId: "pharmacy", totalCents: 2000, taxType: "medical", items: [item("Advil", 900, "medical"), item("Gum", 300, null)] },
    { ...base, id: "b", date: "2026-02-02", merchant: "Kroger", categoryId: "food", totalCents: 8000, taxType: null, items: [item("Bandages", 500, "medical"), item("Milk", 400, null), item("Printer ink", 2500, "business")] },
    { ...base, id: "c", date: "2026-03-02", merchant: "Target", categoryId: "home", totalCents: 4000, taxType: null, items: [] },
  ];
  it("counts a deductible receipt in full, otherwise only its marked items", () => {
    const e = deductibles(receipts, (id) => `cat:${id}`);
    expect(e.map((x) => [x.receipt.id, x.taxType, x.cents, x.what])).toEqual([
      ["a", "medical", 2000, "cat:pharmacy"],
      ["b", "medical", 500, "Bandages"],
      ["b", "business", 2500, "Printer ink"],
    ]);
    expect(byTaxType(e).map((g) => [g.type, g.cents, g.count])).toEqual([
      ["medical", 2500, 2],
      ["business", 2500, 1],
    ]);
  });
});

describe("who a receipt was for, in the workbook", () => {
  const base = { time: null, merchant: "Campus Books", merchantId: null, address: null, categoryId: null, subtotalCents: null, taxCents: null, tipCents: null, feesCents: null, discountCents: null, totalCents: 2400, paymentMethod: null, cardBrand: null, ownerId: "liv", owner: "Liv Falk", private: false, status: "filed", taxType: null, notes: null, returnBy: null, source: "upload", items: [], files: [] };
  const tree = { cats: [], byId: new Map(), top: () => null } as unknown as Parameters<typeof workbookSheets>[1];
  const sheet = (...receipts: Parameters<typeof workbookSheets>[0]) => workbookSheets(receipts, tree)[0]!;
  it("says who paid and who covered it, only once somebody did", () => {
    expect(sheet({ ...base, id: "a", date: "2026-12-01" }).columns.map((c) => c.header)).not.toContain("Covered by");
    const both = sheet({ ...base, id: "a", date: "2026-12-01" }, { ...base, id: "b", date: "2026-12-02", paidBy: "Liv Falk", coveredBy: "Runa Falk, Odin Falk" });
    const at = (row: number, header: string) => both.rows[row]![both.columns.findIndex((c) => c.header === header)];
    expect([at(0, "Covered by"), at(1, "Covered by"), at(1, "Whose"), at(1, "Paid by")]).toEqual(["", "Runa Falk, Odin Falk", "Liv Falk", "Liv Falk"]);
  });
});

describe("export years", () => {
  it("accepts a year or all", () => {
    expect(yearRange("2026")).toEqual({ from: "2026-01-01", to: "2026-12-31", label: "2026" });
    expect(yearRange("all")?.label).toBe("all");
    expect(yearRange("1999")).toBeNull();
    expect(yearRange("20x6")).toBeNull();
    expect(yearRange(null)).toBeNull();
  });
});
