import { describe, expect, it } from "vitest";
import { formatSize, nameKey, parseSize, stripSize, wordingKey } from "@/lib/products/match";
import { latestAt, lowestLately, priceJumps, pricePoints, type Purchase } from "@/lib/products/prices";

describe("sizes in names", () => {
  it("reads one clear size", () => {
    expect(parseSize("Great Value 2% milk, 1 gallon")).toEqual({ size: 1, unit: "gal" });
    expect(parseSize("Orange juice 52 fl oz")).toEqual({ size: 52, unit: "fl_oz" });
    expect(parseSize("Half gallon milk")).toEqual({ size: 0.5, unit: "gal" });
    expect(parseSize("Large eggs, dozen")).toEqual({ size: 12, unit: "ct" });
    expect(parseSize("SPARKLING WATER 12PK")).toEqual({ size: 12, unit: "ct" });
  });
  it("says nothing when there is none, or two", () => {
    expect(parseSize("2% milk")).toBeNull();
    expect(parseSize("Cola, 12 pack, 12 fl oz")).toBeNull();
    expect(parseSize("ADVIL 200MG")).toBeNull();
  });
  it("takes the size off the name", () => {
    expect(stripSize("2% milk, 1 gallon")).toBe("2% milk");
    expect(stripSize("Large eggs (12 ct)")).toBe("Large eggs");
    expect(stripSize("Half gallon milk")).toBe("milk");
    expect(stripSize("Bananas")).toBe("Bananas");
  });
  it("prints sizes", () => {
    expect(formatSize(0.5, "gal")).toBe("0.5 gal");
    expect(formatSize(1, "lb")).toBe("per lb");
    expect(formatSize(12, "fl_oz")).toBe("12 fl oz");
    expect(formatSize(3, "nonsense")).toBeNull();
    expect(formatSize(null, "oz")).toBeNull();
  });
});

describe("matching", () => {
  it("ignores word order, plurals, capitals and punctuation", () => {
    const gal = { size: 1, unit: "gal" } as const;
    expect(nameKey("Milk, whole", gal)).toBe(nameKey("Whole milk", gal));
    expect(nameKey("Bananas", null)).toBe(nameKey("banana", null));
    expect(nameKey("Swiss cheese", null)).not.toBe(nameKey("Swis cheese", null));
  });
  it("keeps different sizes and kinds apart", () => {
    expect(nameKey("Whole milk", { size: 1, unit: "gal" })).not.toBe(nameKey("Whole milk", { size: 0.5, unit: "gal" }));
    expect(nameKey("Whole milk", null)).not.toBe(nameKey("2% milk", null));
  });
  it("matches a store's wording without item numbers, multipliers and tax flags", () => {
    expect(wordingKey("GV 2% MLK GAL 007874235186 F")).toBe(wordingKey("GV 2% MLK GAL"));
    expect(wordingKey("SOURDOUGH BREAD 2 @ 3.29")).toBe("sourdough bread");
  });
  it("won't match on a department name", () => {
    for (const s of ["GROCERY", "Produce", "DEPT 12", "TAXABLE ITEM", "4011", ""]) expect(wordingKey(s)).toBeNull();
  });
});

let n = 0;
const buy = (date: string, merchantId: string, paidCents: number, quantity = 1, receiptId = `r${++n}`): Purchase => ({ receiptId, date, merchantId, merchantName: merchantId.toUpperCase(), quantity, paidCents });

describe("prices", () => {
  it("is what one cost, one point per receipt, oldest first", () => {
    const pts = pricePoints([buy("2026-11-09", "a", 700, 2), buy("2026-11-02", "a", 300, 1, "x"), buy("2026-11-02", "a", 340, 1, "x"), buy("2026-11-03", "a", 0)]);
    expect(pts.map((p) => [p.date, p.cents, p.quantity])).toEqual([
      ["2026-11-02", 320, 2],
      ["2026-11-09", 350, 2],
    ]);
  });
  it("handles weights", () => {
    expect(pricePoints([buy("2026-11-02", "a", 142, 2.4)])[0]!.cents).toBe(59);
  });
  it("compares with the visit before at the same store", () => {
    const pts = pricePoints([buy("2026-10-01", "a", 300), buy("2026-10-08", "b", 900), buy("2026-10-15", "a", 320)]);
    expect(latestAt(pts, "a")).toMatchObject({ changeCents: 20, point: { cents: 320 } });
    expect(latestAt(pts, "b")!.changeCents).toBeNull();
    expect(latestAt(pts, "c")).toBeNull();
  });
  it("names the lowest store from recent visits only, and never on a tie", () => {
    const pts = pricePoints([buy("2026-01-01", "old", 100), buy("2026-10-01", "a", 200), buy("2026-11-01", "a", 400), buy("2026-11-02", "b", 350)]);
    expect(lowestLately(pts, "2026-09-01")!.merchantId).toBe("b");
    expect(lowestLately(pts, "2026-11-02")).toBeNull();
    expect(lowestLately(pricePoints([buy("2026-11-01", "a", 400), buy("2026-11-02", "b", 400)]), "2026-09-01")).toBeNull();
  });
});

describe("price jumps", () => {
  const item = (...purchases: Purchase[]) => [{ id: "p", name: "Eggs", points: pricePoints(purchases) }];
  const usual = [buy("2026-08-01", "a", 300), buy("2026-09-01", "a", 310), buy("2026-10-01", "a", 290)];
  it("needs 10% and 25 cents over the usual price at that store", () => {
    expect(priceJumps(item(...usual, buy("2026-11-03", "a", 330)), "2026-11")).toEqual([{ productId: "p", name: "Eggs", merchant: "A", fromCents: 300, toCents: 330 }]);
    expect(priceJumps(item(...usual, buy("2026-11-03", "a", 324)), "2026-11")).toEqual([]);
    const cheap = [buy("2026-08-01", "a", 50), buy("2026-09-01", "a", 50), buy("2026-10-01", "a", 50)];
    expect(priceJumps(item(...cheap, buy("2026-11-03", "a", 70)), "2026-11")).toEqual([]);
  });
  it("isn't fooled by another store, a short history or another month", () => {
    expect(priceJumps(item(...usual, buy("2026-11-03", "b", 900)), "2026-11")).toEqual([]);
    expect(priceJumps(item(...usual.slice(1), buy("2026-11-03", "a", 900)), "2026-11")).toEqual([]);
    expect(priceJumps(item(...usual, buy("2026-12-03", "a", 900)), "2026-11")).toEqual([]);
  });
});
