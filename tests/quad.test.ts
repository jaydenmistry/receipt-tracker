import { describe, expect, it } from "vitest";
import { area, cut, cutSize, grow, homography, inside, isUsable, type Quad, tidy, turn } from "@/lib/photo/quad";

const box = (x: number, y: number, w: number, h: number): Quad => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

/** A 40×80 "receipt" with a different grey in each quarter, drawn onto a photo along an outline. */
function photo(q: Quad, width: number, height: number) {
  const data = new Uint8Array(width * height).fill(10);
  const [a, b, c, d, e, f, g, h] = homography(q);
  for (let v = 0; v < 1; v += 0.002)
    for (let u = 0; u < 1; u += 0.002) {
      const w = g * u + h * v + 1;
      const x = Math.floor(((a * u + b * v + c) / w) * width);
      const y = Math.floor(((d * u + e * v + f) / w) * height);
      data[Math.min(height - 1, y) * width + Math.min(width - 1, x)] = (v < 0.5 ? 100 : 180) + (u < 0.5 ? 0 : 40);
    }
  return { data, width, height, channels: 1 };
}
const quarters = (c: { data: Uint8Array; width: number; height: number }) =>
  [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ].map(([u, v]) => c.data[Math.floor(v! * c.height) * c.width + Math.floor(u! * c.width)]);

const tidied = (list: Quad[]) => tidy(list.map((q) => ({ q }))).map((x) => x.q);

describe("cutting a receipt out", () => {
  it("gives a flat, upright one whichever way it was lying", () => {
    const tilted: Quad = [[0.3, 0.1], [0.7, 0.2], [0.62, 0.9], [0.2, 0.75]];
    const sideways: Quad = [[0.9, 0.2], [0.85, 0.7], [0.1, 0.8], [0.15, 0.25]];
    const upsideDown: Quad = [[0.8, 0.9], [0.3, 0.85], [0.35, 0.1], [0.82, 0.12]];
    for (const q of [tilted, sideways, upsideDown]) {
      expect(isUsable(q)).toBe(true);
      expect(quarters(cut(photo(q, 300, 400), q))).toEqual([100, 140, 180, 220]);
    }
  });
  it("turns a quarter at a time, and back round after four", () => {
    const q = box(0.2, 0.2, 0.4, 0.6);
    expect(quarters(cut(photo(q, 200, 200), turn(q)))).toEqual([140, 220, 100, 180]);
    expect(turn(turn(turn(turn(q))))).toEqual(q);
  });
  it("keeps the photo's own detail, up to a limit", () => {
    expect(cutSize(box(0.1, 0.1, 0.25, 0.5), 3000, 4000)).toEqual({ width: 750, height: 2000 });
    expect(cutSize(box(0.1, 0.1, 0.25, 0.5), 3000, 4000, 1000)).toEqual({ width: 375, height: 1000 });
  });
});

describe("outlines", () => {
  it("refuses what can't be cut out", () => {
    const [a, b, c, d] = box(0.2, 0.2, 0.4, 0.4);
    expect(isUsable([a, c, b, d])).toBe(false); // crossed over
    expect(isUsable([a, d, c, b])).toBe(false); // a mirror image
    expect(isUsable(box(0.2, 0.2, 0.001, 0.001))).toBe(false);
    expect(isUsable(box(0.8, 0.2, 0.4, 0.4))).toBe(false); // off the photo
    expect(isUsable([[Number.NaN, 0], b, c, d])).toBe(false);
  });
  it("grows a little but never off the photo", () => {
    const q = grow(box(0, 0.4, 0.5, 0.2), 0.1);
    expect(q[0]![0]).toBe(0);
    expect(q[1]![0]).toBeCloseTo(0.525);
    expect(area(q)).toBeGreaterThan(0.1);
  });
  it("lists each receipt once, in reading order, even when a row isn't quite level", () => {
    const [one, two, three, four] = [box(0.05, 0.12, 0.25, 0.3), box(0.4, 0.08, 0.25, 0.3), box(0.7, 0.15, 0.25, 0.3), box(0.1, 0.6, 0.3, 0.3)];
    const again = box(0.41, 0.09, 0.25, 0.3);
    expect(tidied([four, three, two, again, one])).toEqual([one, two, three, four]);
    expect(tidied([[[0, 0], [2, 0], [2, 1], [0, 1]] as Quad])).toEqual([box(0, 0, 1, 1)]); // pulled back onto the photo
  });
  it("knows what's inside", () => {
    expect(inside(box(0.2, 0.2, 0.2, 0.2), [0.3, 0.3])).toBe(true);
    expect(inside(box(0.2, 0.2, 0.2, 0.2), [0.5, 0.3])).toBe(false);
  });
});
