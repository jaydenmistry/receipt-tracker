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
});
