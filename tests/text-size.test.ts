import { describe, expect, it } from "vitest";
import { chosenSize, fromIos, textScale } from "@/lib/text-size";

describe("text size", () => {
  it("is the usual size when nothing was picked", () => {
    expect(textScale(undefined, undefined)).toBe(1);
    expect(textScale("", "")).toBe(1);
  });
  it("only takes sizes that can be picked", () => {
    expect(chosenSize("1.15")).toBe(1.15);
    expect(chosenSize("9")).toBe(1);
    expect(chosenSize("<script>")).toBe(1);
  });
  it("follows an iPhone's setting", () => {
    expect(fromIos(17)).toBe(1);
    expect(fromIos(21)).toBe(1.24);
    expect(fromIos(53)).toBe(1.6);
    expect(fromIos(14)).toBe(0.9);
  });
  it("adds the two up, within what the layout can take", () => {
    expect(textScale("1.15", "1.24")).toBe(1.43);
    expect(textScale("1.3", "1.6")).toBe(2);
    expect(textScale("1", "500")).toBe(1.6);
  });
});
