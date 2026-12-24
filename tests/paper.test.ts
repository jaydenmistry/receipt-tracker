import { describe, expect, it } from "vitest";
import type { Word } from "@/lib/ocr";
import { findPaper } from "@/lib/photo/paper";
import { aroundText, spotTotal } from "@/lib/photo/spot";

/** A photo of 150 x 200, by what each spot on it looks like. */
const photo = (at: (x: number, y: number) => [number, number, number]) => {
  const px = new Uint8Array(150 * 200 * 3);
  for (let y = 0; y < 200; y++) for (let x = 0; x < 150; x++) px.set(at(x, y), (y * 150 + x) * 3);
  return findPaper(px, 150, 200, 3);
};
const wood: [number, number, number] = [150, 115, 80];
const white: [number, number, number] = [238, 236, 231];
const ink: [number, number, number] = [60, 60, 60];
const on = (x: number, y: number, [x0, y0, x1, y1]: number[]) => x >= x0! && x < x1! && y >= y0! && y < y1!;

describe("finding the paper", () => {
  it("finds a sheet with print on it", () => {
    const sheet = [45, 60, 105, 150];
    const box = photo((x, y) => (on(x, y, sheet) ? (y % 6 === 0 && x % 3 && on(x, y, [50, 65, 100, 145]) ? ink : white) : wood))!;
    expect(box.x).toBeCloseTo(45 / 150 - 0.03, 1);
    expect(box.y).toBeCloseTo(60 / 200 - 0.03, 1);
    expect(box.x + box.w).toBeGreaterThanOrEqual(105 / 150);
    expect(box.y + box.h).toBeGreaterThanOrEqual(150 / 200);
    expect(box.w).toBeLessThan(0.5);
  });
  it("isn't drawn to a cup beside it", () => {
    const box = photo((x, y) => (on(x, y, [20, 80, 90, 180]) ? white : Math.hypot(x - 125, y - 25) < 14 ? [250, 250, 250] : wood))!;
    expect(box.y).toBeGreaterThan(0.3);
    expect(box.x + box.w).toBeLessThan(0.7);
  });
  it("shows everything when there's nothing to tell apart", () => {
    expect(photo(() => white)).toBeNull();
    expect(photo((x, y) => (on(x, y, [40, 50, 110, 150]) ? white : [230, 229, 226]))).toBeNull();
    expect(photo((x, y) => (on(x, y, [2, 2, 148, 198]) ? white : wood))).toBeNull(); // it fills the photo
    expect(photo((x, y) => (on(x, y, [70, 90, 82, 100]) ? white : wood))).toBeNull(); // too small
  });
});

const row = (y: number, ...words: [string, number, number?][]): Word[] => words.map(([text, x, w = text.length * 10]) => ({ text, line: `1.1.${y}`, x, y, w, h: 18 }));

describe("finding the total on it", () => {
  const receipt = [...row(100, ["SUBTOTAL", 10], ["37.95", 400]), ...row(130, ["TAX", 10], ["1.42", 410]), ...row(160, ["TOTAL", 10], ["39.37", 400]), ...row(200, ["VISA", 10], ["****4417", 60], ["39.37", 400])];
  it("takes the amount beside the word", () => {
    expect(spotTotal(receipt, 3937)).toMatchObject({ text: "39.37", y: 160 });
  });
  it("goes by the line, however askew it lies", () => {
    // The right end is higher by a whole line, so the card's amount is level with "TOTAL".
    const askew: Word[] = [
      { text: "TOTAL", line: "1.1.6", x: 10, y: 160, w: 60, h: 18 },
      { text: "39.37", line: "1.1.6", x: 400, y: 140, w: 60, h: 18 },
      { text: "VISA", line: "1.1.7", x: 10, y: 182, w: 50, h: 18 },
      { text: "39.37", line: "1.1.7", x: 400, y: 161, w: 60, h: 18 },
    ];
    expect(spotTotal(askew, 3937)).toMatchObject({ y: 140 });
    // Split in two by the gap: the nearest one.
    expect(spotTotal(askew.map((w) => (w.text === "39.37" ? { ...w, line: `2.1.${w.y}` } : w)).map((w) => (w.y === 161 ? { ...w, y: 181 } : w)), 3937)).toMatchObject({ y: 140 });
  });
  it("puts up with a receipt that lies askew, a $ and an amount in two pieces", () => {
    expect(spotTotal([...row(160, ["T0TAL", 10]), ...row(176, ["$39.", 400], ["37", 442])], 3937)).toMatchObject({ x: 400, w: 62 });
    expect(spotTotal([...row(100, ["Total:", 10], ["1,234.56", 380])], 123456)).toMatchObject({ x: 380 });
    expect(spotTotal([...row(100, ["TOTAL", 10], ["-26.75", 380])], -2675)).toMatchObject({ x: 380 });
  });
  it("falls back to the amount by itself, then to the word", () => {
    expect(spotTotal([...row(100, ["SUBTOTAL", 10], ["37.95", 400]), ...row(200, ["VISA", 10], ["39.37", 400])], 3937)).toMatchObject({ y: 200 });
    expect(spotTotal(receipt, 8937)).toMatchObject({ text: "TOTAL", y: 160 });
    expect(spotTotal(receipt, null)).toMatchObject({ text: "TOTAL", y: 160 });
  });
  it("isn't fooled by a store number or a subtotal", () => {
    expect(spotTotal([...row(20, ["STORE", 10], ["3937", 80]), ...row(100, ["SUBTOTAL", 10], ["37.95", 400])], 3937)).toBeNull();
    expect(spotTotal([], 100)).toBeNull();
  });
});

describe("a white receipt on a white table", () => {
  it("is where the print is, give or take a stray letter", () => {
    const lines = Array.from({ length: 12 }, (_, i) => row(300 + i * 30, ["ORGANIC", 300], ["BANANAS", 380], ["12.99", 540])).flat();
    const box = aroundText([...lines, ...row(20, ["~", 5]), ...row(950, ["ii", 900])])!;
    expect(box.x).toBeGreaterThan(260);
    expect(box.x + box.w).toBeLessThan(640);
    expect(box.y).toBeGreaterThan(270);
    expect(box.y + box.h).toBeLessThan(690);
    expect(aroundText(row(10, ["TOTAL", 10]))).toBeNull();
  });
});
