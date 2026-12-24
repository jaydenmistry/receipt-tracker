import { describe, expect, it } from "vitest";
import { type Bought, findPurchase, type GivenBack, linesOf, type Purchase, type Return } from "@/lib/returns/match";

const back = (id: string, description: string, cents: number, over: Partial<GivenBack> = {}): GivenBack => ({ id, description, name: null, cents, quantity: 1, ...over });
const bought = (id: string, description: string, cents: number, over: Partial<Bought> = {}): Bought => ({ id, description, name: null, cents, quantity: 1, left: 1, ...over });
const ret = (lines: GivenBack[], over: Partial<Return> = {}): Return => ({ date: "2026-06-20", last4: null, originalDate: null, cents: lines.reduce((s, l) => s + l.cents, 0), lines, ...over });
const buy = (id: string, date: string, lines: Bought[], over: Partial<Purchase> = {}): Purchase => ({ id, date, last4: null, cents: lines.reduce((s, l) => s + l.cents, 0), lines, ...over });
const what = (r: Return, ps: Purchase[]) => {
  const f = findPurchase(r, ps);
  return f.sure ? `sure ${f.sure.purchaseId}` : f.maybe.length ? `ask ${f.maybe.map((x) => x.purchaseId).join(",")}` : "none";
};

describe("finding what a return came from", () => {
  const toaster = buy("p1", "2026-06-02", [bought("a", "TOASTER 2 SLICE", 2488), bought("b", "DISH TOWELS", 497), bought("c", "MILK GAL", 379)]);

  it("knows the purchase by the store's own wording", () => {
    const r = ret([back("x", "TOASTER 2 SLICE", 2488), back("y", "DISH TOWELS", 497)]);
    expect(what(r, [toaster, buy("p2", "2026-06-10", [bought("d", "EGGS LARGE", 412)])])).toBe("sure p1");
    expect([...findPurchase(r, [toaster]).sure!.lines]).toEqual([["x", "a"], ["y", "b"]]);
  });
  it("still knows it when less came back than it cost, or by the item number", () => {
    expect(what(ret([back("x", "TOASTER 2 SLICE", 1999)]), [toaster])).toBe("sure p1");
    expect(what(ret([back("x", "RTN 0622432701 TSTR", 2488)]), [buy("p", "2026-06-02", [bought("a", "TOASTER 0622432701", 2488)])])).toBe("sure p");
  });
  it("asks when the same thing was bought twice, unless the receipt says when", () => {
    const twice = [toaster, buy("p2", "2026-05-20", [bought("d", "TOASTER 2 SLICE", 2488)])];
    expect(what(ret([back("x", "TOASTER 2 SLICE", 2488)]), twice)).toBe("ask p1,p2");
    expect(what(ret([back("x", "TOASTER 2 SLICE", 2488)], { originalDate: "2026-05-20" }), twice)).toBe("sure p2");
  });
  it("asks when only the price or part of the name fits", () => {
    expect(what(ret([back("x", "RETURNED ITEM", 2488)], { last4: "4417" }), [buy("p", "2026-06-02", [bought("a", "TOASTER", 2488)], { last4: "4417" })])).toBe("ask p");
    expect(what(ret([back("x", "SLICE TOASTER BLK", 2300)]), [toaster])).toBe("ask p1");
  });
  it("has nothing to ask when the purchase isn't here", () => {
    expect(what(ret([back("x", "THROW PILLOW", 2500)]), [toaster])).toBe("none");
    expect(what(ret([back("x", "TOASTER 2 SLICE", 2488)]), [])).toBe("none");
    // Bought after it was returned, or long before.
    expect(what(ret([back("x", "TOASTER 2 SLICE", 2488)]), [{ ...toaster, date: "2026-06-21" }])).toBe("none");
    expect(what(ret([back("x", "TOASTER 2 SLICE", 2488)]), [{ ...toaster, date: "2025-01-02" }])).toBe("none");
  });
  it("doesn't take a purchase from another day for the one the receipt names", () => {
    const r = ret([back("x", "TOASTER 2 SLICE", 2488)], { originalDate: "2026-04-01" });
    expect(what(r, [toaster])).toBe("ask p1");
    expect(what(ret([back("x", "SLICE TOASTER BLK", 2300)], { originalDate: "2026-04-01" }), [toaster])).toBe("none");
  });
  it("passes over what was already given back", () => {
    const gone = buy("p1", "2026-06-02", [bought("a", "TOASTER 2 SLICE", 2488, { left: 0 })]);
    expect(what(ret([back("x", "TOASTER 2 SLICE", 2488)]), [gone, buy("p2", "2026-05-20", [bought("d", "TOASTER 2 SLICE", 2488)])])).toBe("sure p2");
  });
  it("compares the price of one, not of the line", () => {
    const three = buy("p", "2026-06-02", [bought("a", "GLASS JAR", 1500, { quantity: 3, left: 3 })]);
    expect(what(ret([back("x", "GLASS JAR", 500)]), [three])).toBe("sure p");
  });
  it("goes by the amount when nothing is itemized", () => {
    expect(what(ret([], { cents: 2488 }), [buy("p", "2026-06-02", [], { cents: 2488 })])).toBe("ask p");
    expect(what(ret([], { cents: 2488, originalDate: "2026-06-02" }), [buy("p", "2026-06-02", [], { cents: 2488 })])).toBe("sure p");
  });
  it("pairs up lines for a purchase someone picked", () => {
    expect([...linesOf(ret([back("x", "MILK", 379)]), toaster)]).toEqual([["x", "c"]]);
  });
});
