import { describe, expect, it } from "vitest";
import { wordStarts } from "@/lib/search";

describe("searching while typing", () => {
  it("looks for each word at the start of a word", () => {
    expect(wordStarts("  chick   thi ")).toEqual(["\\mchick", "\\mthi"]);
    expect(wordStarts("")).toEqual([]);
  });
  it("takes punctuation as it is, never as part of a pattern", () => {
    expect(wordStarts("joe's")).toEqual(["\\mjoe\\'s"]);
    expect(wordStarts(".* (a|b) $12.50 c++")).toEqual(["\\.\\*", "\\(a\\|b\\)", "\\$12\\.50", "\\mc\\+\\+"]);
    expect(wordStarts("crème 7up")).toEqual(["\\mcrème", "\\m7up"]);
  });
  it("keeps to a sensible size", () => {
    expect(wordStarts("a ".repeat(50))).toHaveLength(8);
    expect(wordStarts("x".repeat(500))[0]!.length).toBeLessThanOrEqual(202);
  });
});
