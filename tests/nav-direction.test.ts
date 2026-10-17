import { describe, expect, it } from "vitest";
import { navDirection } from "@/lib/nav-direction";

describe("navDirection", () => {
  it("slides forward when drilling in", () => {
    expect(navDirection("/receipts", "/receipts/abc")).toBe("forward");
    expect(navDirection("/", "/receipts/abc")).toBe("forward");
    expect(navDirection("/more", "/insights")).toBe("forward");
  });
  it("slides back to an ancestor", () => {
    expect(navDirection("/receipts/abc", "/receipts")).toBe("back");
    expect(navDirection("/settings/account/", "/settings")).toBe("back");
  });
  it("never treats Home as an ancestor", () => {
    expect(navDirection("/receipts", "/")).toBe("forward");
  });
  it("cross-fades between tabs and does nothing for the same page", () => {
    expect(navDirection("/receipts/abc", "/budgets", { fromNav: true })).toBe("tab");
    expect(navDirection("/insights", "/insights")).toBe("none");
  });
  it("lets a link force a direction", () => {
    expect(navDirection("/insights", "/more", { hint: "back" })).toBe("back");
    expect(navDirection("/a", "/b", { hint: "bogus" })).toBe("forward");
  });
});
