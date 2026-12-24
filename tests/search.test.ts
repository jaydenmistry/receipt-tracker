import { describe, expect, it } from "vitest";
import { whyFound, wordStarts } from "@/lib/search";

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

describe("why a receipt was found", () => {
  const item = (description: string, normalizedName: string | null, totalCents = 100) => ({ description, normalizedName, totalCents });
  const depot = { store: "The Home Depot", notes: null, items: [item("RYB 18V DRL KIT", "Ryobi drill driver kit", 12900), item("DRILL BIT ST", "Drill bit set", 1997), item("2X4X8", "Lumber", 498)] };
  it("names the item, and how many others fit", () => {
    expect(whyFound("drill", depot)).toEqual({ text: "Ryobi drill driver kit", cents: 12900, more: 1 });
    expect(whyFound("drill bit", depot)).toEqual({ text: "Drill bit set", cents: 1997, more: 0 });
    expect(whyFound("drills", depot)?.text).toBe("Ryobi drill driver kit");
  });
  it("says nothing the store's name already says", () => {
    expect(whyFound("home dep", depot)).toBeNull();
    expect(whyFound("depot lumber", depot)?.text).toBe("Lumber");
  });
  it("only counts the start of a word", () => {
    expect(whyFound("ham", { store: "Corner", notes: null, items: [item("SHAMPOO", "Shampoo"), item("HAM SMKD", "Smoked ham")] })?.text).toBe("Smoked ham");
    expect(whyFound("rill", depot)).toBeNull();
  });
  it("falls back to the note, and has nothing to say about a category", () => {
    expect(whyFound("birthday", { store: "Target", notes: "Birthday gift\nfor Mom", items: [] })).toEqual({ text: "Birthday gift for Mom", cents: null, more: 0 });
    expect(whyFound("groceries", { store: "Target", notes: null, items: [item("MILK", "Milk")] })).toBeNull();
  });
  it("takes whatever is typed", () => {
    for (const q of ["7-up", "m&m's", "$5 (off)", "50% .*", "[x]", "a\\b", "é", "🙂", "s"]) expect(() => whyFound(q, depot)).not.toThrow();
    expect(whyFound("m&m", { store: "CVS", notes: null, items: [item("M&M PNUT", "M&M's peanut")] })?.text).toBe("M&M's peanut");
  });
});
