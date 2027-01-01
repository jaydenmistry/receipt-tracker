import { describe, expect, it } from "vitest";
import { entryFor, tabFor } from "@/lib/nav-tabs";

describe("tabFor", () => {
  it("lights a tab on every page", () => {
    expect(tabFor("/")).toBe("/");
    expect(tabFor("/receipts/abc")).toBe("/receipts");
    expect(tabFor("/receipts/deleted")).toBe("/receipts");
    expect(tabFor("/review")).toBe("/receipts");
    expect(tabFor("/scan/split/abc")).toBe("/scan");
    expect(tabFor("/payback/people")).toBe("/payback");
    for (const p of ["/more", "/budgets", "/stores/abc", "/items/abc", "/bank/connect", "/settings/account", "/taxes", "/exports", "/insights", "/returns/abc", "/warranties"]) expect(tabFor(p)).toBe("/more");
  });
  it("doesn't mistake a longer name for a page", () => {
    expect(tabFor("/reviewer")).toBe("/more");
  });
});

describe("entryFor", () => {
  it("finds the sidebar's entry", () => {
    const all = ["/", "/receipts", "/stores", "/settings"];
    expect(entryFor("/", all)).toBe("/");
    expect(entryFor("/items/abc", all)).toBe("/stores");
    expect(entryFor("/settings/cards", all)).toBe("/settings");
    expect(entryFor("/scan", all)).toBeNull();
  });
});
