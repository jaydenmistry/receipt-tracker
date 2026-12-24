import { describe, expect, it } from "vitest";
import { project, releaseVelocity, rubberband } from "@/lib/client/gesture";
import { doubtedFields } from "@/lib/review";

describe("project", () => {
  it("throws further at the scroll rate than the snappy one", () => {
    expect(project(1000)).toBeCloseTo(499, 0);
    expect(project(1000, 0.99)).toBeCloseTo(99, 0);
    expect(project(-1000, 0.99)).toBeCloseTo(-99, 0);
    expect(project(0)).toBe(0);
  });
});

describe("rubberband", () => {
  it("follows less the further it goes, keeping the direction", () => {
    const a = rubberband(100, 400);
    const b = rubberband(200, 400);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(100);
    expect(b - a).toBeLessThan(a);
    expect(rubberband(-100, 400)).toBeCloseTo(-a);
    expect(rubberband(1e9, 400)).toBeLessThan(400);
  });
});

describe("releaseVelocity", () => {
  it("measures the last 120ms in px/s", () => {
    const s = [
      { t: 0, v: 0 },
      { t: 100, v: 50 },
      { t: 150, v: 100 },
      { t: 200, v: 150 },
    ];
    expect(releaseVelocity(s, 200)).toBeCloseTo(1000);
  });
  it("is 0 when the finger had stopped before letting go", () => {
    expect(releaseVelocity([{ t: 0, v: 0 }, { t: 50, v: 80 }], 400)).toBe(0);
  });
  it("is 0 when the samples are too close together to trust", () => {
    expect(releaseVelocity([{ t: 100, v: 0 }, { t: 110, v: 40 }], 110)).toBe(0);
  });
});

describe("doubtedFields", () => {
  it("maps reasons to the fields they cast doubt on", () => {
    expect([...doubtedFields(["totals_mismatch"])].sort()).toEqual(["fees", "subtotal", "tax", "total"]);
    expect(doubtedFields(["low_confidence", "possible_duplicate"]).size).toBe(0);
    expect(doubtedFields(["missing_date", "unknown_category"]).has("purchaseDate")).toBe(true);
  });
});
