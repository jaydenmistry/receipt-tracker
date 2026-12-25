import { describe, expect, it } from "vitest";
import type { PlaidTransaction } from "@/lib/plaid/client";
import { type FeedRow, type Known, plan, toCharge } from "@/lib/plaid/convert";
import { open, seal } from "@/lib/plaid/secret";

const KEY = "k".repeat(64);
const t = (over: Partial<PlaidTransaction> = {}): PlaidTransaction => ({ transaction_id: "t1", account_id: "a", amount: 12.34, iso_currency_code: "USD", date: "2026-12-10", authorized_date: "2026-12-08", name: "Corner Cafe", original_description: "SQ *CORNER CAFE 4417 ATLANTA GA", pending: false, ...over });
const pfc = (primary: string) => ({ personal_finance_category: { primary } });

describe("the stored token", () => {
  it("comes back only with the same key and for the same connection", () => {
    const s = seal("access-1", KEY, "item-1");
    expect(s).not.toContain("access-1");
    expect(seal("access-1", KEY, "item-1")).not.toBe(s);
    expect(open(s, KEY, "item-1")).toBe("access-1");
    expect(() => open(s, `${KEY}x`, "item-1")).toThrow();
    expect(() => open(s, KEY, "item-2")).toThrow();
    expect(() => open(`${s.slice(0, -2)}AA`, KEY, "item-1")).toThrow();
    expect(() => open("access-1", KEY, "item-1")).toThrow();
  });
});

describe("a bank's transaction as a charge", () => {
  it("uses the day it was bought and the bank's own wording", () => {
    expect(toCharge(t(), "card")).toMatchObject({ mark: "plaid|t1", date: "2026-12-08", bought: true, posted: "2026-12-10", cents: 1234, kind: "purchase", description: "SQ *CORNER CAFE 4417 ATLANTA GA" });
    expect(toCharge(t({ authorized_date: null, original_description: null }), "card")).toMatchObject({ date: "2026-12-10", bought: false, description: "Corner Cafe" });
    expect(toCharge(t({ amount: 0.1 + 0.2 }), "card")!.cents).toBe(30);
  });
  it("waits for pending ones, and leaves out other currencies", () => {
    expect(toCharge(t({ pending: true }), "card")).toBeNull();
    expect(toCharge(t({ iso_currency_code: "EUR" }), "card")).toBeNull();
    expect(toCharge(t({ amount: 0 }), "card")).toBeNull();
  });
  it("sets aside what isn't a purchase", () => {
    expect(toCharge(t({ amount: -400, original_description: "PAYMENT THANK YOU", ...pfc("LOAN_PAYMENTS") }), "card")!.kind).toBe("transfer");
    expect(toCharge(t({ amount: 400, original_description: "CHASE EPAY", ...pfc("LOAN_PAYMENTS") }), "checking")!.kind).toBe("transfer");
    expect(toCharge(t({ amount: 12, original_description: "MONTHLY SERVICE CHARGE", ...pfc("BANK_FEES") }), "checking")!.kind).toBe("fee");
    // A friend's Zelle stays money in, so it can still be offered as a repayment.
    expect(toCharge(t({ amount: -50, original_description: "ZELLE FROM PAT DOE", ...pfc("TRANSFER_IN") }), "checking")!.kind).toBe("income");
    expect(toCharge(t({ amount: -20, original_description: "TARGET RETURN", ...pfc("GENERAL_MERCHANDISE") }), "card")!.kind).toBe("refund");
    // Banks file some restaurants and apps under loans and transfers.
    expect(toCharge(t({ amount: 20, original_description: "WINGS 699", ...pfc("LOAN_PAYMENTS") }), "card")!.kind).toBe("purchase");
    expect(toCharge(t({ amount: 20, original_description: "PAYPAL *BIKE SHOP", ...pfc("TRANSFER_OUT") }), "card")!.kind).toBe("purchase");
  });
});

describe("fitting a feed into what's here", () => {
  const row = (id: string, over: Partial<FeedRow> = {}): FeedRow => ({ mark: `plaid|${id}`, date: "2026-12-10", bought: true, posted: "2026-12-11", description: "CAFE", key: "cafe", cents: 500, kind: "purchase", ...over });
  const known = (id: string, over: Partial<Known> = {}): Known => ({ id, fingerprint: `2026-12-10|500||${id}|1`, date: "2026-12-10", cents: 500, key: "cafe", ...over });
  const from = "2026-12-01";

  it("adds what's new, from the chosen day on", () => {
    expect(plan([], [row("a"), row("old", { date: "2026-11-30" })], [], from)).toEqual({ update: [], add: [row("a")], drop: [] });
  });
  it("changes nothing when the same page comes twice", () => {
    const here = known("1", { fingerprint: "plaid|a" });
    expect(plan([here], [row("a"), row("a", { cents: 650 })], [], from)).toEqual({ update: [{ id: "1", row: row("a", { cents: 650 }) }], add: [], drop: [] });
  });
  it("takes over a charge from an uploaded file, even one from before the chosen day", () => {
    const file = known("1", { date: "2026-11-28" });
    expect(plan([file], [row("a", { date: "2026-11-30" })], [], from)).toMatchObject({ update: [{ id: "1" }], add: [], drop: [] });
    expect(plan([known("1", { date: "2026-12-01" })], [row("a")], [], from).add).toHaveLength(1); // nine days apart: another one
  });
  it("keeps two charges of the same amount apart", () => {
    const p = plan([known("tea", { key: "tea" }), known("cafe")], [row("x"), row("y", { key: "tea" }), row("z")], [], from);
    expect(p.update.map((u) => [u.id, u.row.mark]).sort()).toEqual([["cafe", "plaid|x"], ["tea", "plaid|y"]]);
    expect(p.add.map((r) => r.mark)).toEqual(["plaid|z"]);
  });
  it("follows a charge the bank sends again under a new id, and drops one it took back", () => {
    const here = [known("1", { fingerprint: "plaid|a" }), known("2", { fingerprint: "plaid|b", cents: 900 })];
    expect(plan(here, [row("c", { date: "2026-12-12" })], ["plaid|a", "plaid|b", "plaid|gone"], from)).toEqual({ update: [{ id: "1", row: row("c", { date: "2026-12-12" }) }], add: [], drop: ["2"] });
  });
  it("never takes over a charge that belongs to this feed already", () => {
    expect(plan([known("1", { fingerprint: "plaid|a" })], [row("b")], [], from)).toEqual({ update: [], add: [row("b")], drop: [] });
  });
});
