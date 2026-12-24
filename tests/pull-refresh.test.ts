import { describe, expect, it } from "vitest";
import { ARMED, canRefresh, pulled } from "@/lib/pull-refresh";

describe("pulling down to refresh", () => {
  it("works on screens that show what's going on", () => {
    for (const p of ["/", "/receipts", "/receipts/00000000-0000-4000-8000-000000000001", "/review", "/budgets", "/insights", "/stores", "/stores/x", "/items/x", "/bank", "/bank/receipts", "/payback", "/payback/a~b", "/warranties", "/taxes", "/settings/system", "/receipts/"]) expect(canRefresh(p), p).toBe(true);
  });
  it("stays out of the way where something is typed, drawn or chosen", () => {
    for (const p of ["/scan", "/scan/split/x", "/bank/connect", "/payback/people", "/settings", "/settings/account", "/settings/household", "/exports", "/more", "/receipts/x/y"]) expect(canRefresh(p), p).toBe(false);
  });
  it("follows the finger, less and less", () => {
    expect(pulled(-20)).toBe(0);
    expect(pulled(10)).toBeGreaterThan(8);
    expect(pulled(80)).toBeLessThan(ARMED);
    expect(pulled(120)).toBeGreaterThan(ARMED);
    expect(pulled(800)).toBeLessThan(300);
    expect(pulled(200) - pulled(180)).toBeLessThan(pulled(40) - pulled(20));
  });
});
