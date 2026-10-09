import { describe, expect, it } from "vitest";
import { CATEGORY_ICONS } from "@/components/CategoryIcon";
import { CATEGORY_PRESET } from "@/lib/categories-preset";
import { CATEGORY_COLORS, CATEGORY_ICON_NAMES } from "@/lib/category-style";

describe("category style lists", () => {
  it("offers exactly the icons CategoryIcon can draw", () => {
    expect([...CATEGORY_ICON_NAMES].sort()).toEqual(Object.keys(CATEGORY_ICONS).sort());
  });
  it("covers every preset color and icon", () => {
    for (const top of CATEGORY_PRESET) {
      expect(CATEGORY_COLORS).toContain(top.color);
      expect(CATEGORY_ICON_NAMES).toContain(top.icon);
      for (const ch of top.children ?? []) if (ch.icon) expect(CATEGORY_ICON_NAMES).toContain(ch.icon);
    }
  });
  it("keeps the reds and the accent blue out of the palette", () => {
    for (const c of CATEGORY_COLORS) {
      const [h, sat] = hueSat(c);
      // Saturated reds read as errors and "over budget".
      if (sat > 0.3) expect(h > 12 && h < 345, `${c} is a red`).toBe(true);
      // The accent (#2b5fd0, hue 221) means "tap here".
      if (sat > 0.3) expect(Math.abs(h - 221) > 12, `${c} is the accent blue`).toBe(true);
    }
    expect(CATEGORY_COLORS).not.toContain("#b45309");
    expect(new Set(CATEGORY_COLORS).size).toBe(CATEGORY_COLORS.length);
  });
});

function hueSat(hex: string): [number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return [0, 0];
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const l = (max + min) / 2;
  return [(h * 60 + 360) % 360, d / (1 - Math.abs(2 * l - 1))];
}
