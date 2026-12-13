import { describe, expect, it } from "vitest";
import { bankKey, classify, cleanDescription, guessStore, nameScore } from "@/lib/bank/describe";
import { matchCharges, type MatchCharge, type MatchReceipt, pairKey } from "@/lib/bank/match";

describe("bank wording", () => {
  it("drops account, phone and reference numbers but keeps the store", () => {
    expect(cleanDescription("ZELLE TO PAT 12345678901")).toBe("ZELLE TO PAT");
    expect(cleanDescription("ACME  800-555-0199 CARD XXXXXXXXXXXX4417")).toBe("ACME CARD");
    expect(cleanDescription("CARD 4111 1111 1111 1111 KROGER #420")).not.toMatch(/1111/);
    expect(cleanDescription("KROGER #420 ATLANTA GA")).toBe("KROGER #420 ATLANTA GA");
    expect(cleanDescription("12345678")).toBe("No description");
  });
  it("gives one store one key, whatever the order number", () => {
    expect(bankKey("AMZN Mktp US*2K4XY9ZZ1")).toBe(bankKey("Amazon.com*RT5AB12C3"));
    expect(bankKey("KROGER #420 ATLANTA GA")).toBe(bankKey("KROGER #511 ATLANTA GA"));
    expect(bankKey("SQ *CORNER CAFE")).toBe(bankKey("TST* CORNER CAFE"));
    expect(bankKey("KROGER")).not.toBe(bankKey("KOHLS"));
  });
  it("guesses a readable name", () => {
    expect(guessStore("SQ *CORNER CAFE")).toBe("Corner Cafe");
    expect(guessStore("KROGER #420 ATLANTA GA")).toBe("Kroger");
    expect(guessStore("NETFLIX.COM")).toBe("Netflix");
  });
  it("knows a store by its bank wording", () => {
    for (const [bank, store] of [
      ["KROGER #420 ATLANTA GA", "Kroger"],
      ["TRADER JOE S #737", "Trader Joe's"],
      ["SQ *DANCING GOATS COFFE", "Dancing Goats Coffee"],
      ["WM SUPERCENTER #1184", "Walmart"],
      ["AMZN Mktp US*2K4XY9ZZ1", "Amazon"],
      ["THE HOME DEPOT #0121", "Home Depot"],
      ["BP#9442183 QUICK MART", "BP"],
      ["CVS/PHARMACY #04512", "CVS Pharmacy"],
    ] as const)
      expect([bank, nameScore(bank, store)]).toEqual([bank, expect.toSatisfy((n: number) => n >= 0.75)]);
    for (const [bank, store] of [
      ["KROGER #420", "Kohl's"],
      ["SHELL OIL", "Target"],
      ["BPM RECORDS", "BP"],
      ["CORNER CAFE", "Corner Hardware Supply"],
    ] as const)
      expect([bank, nameScore(bank, store) < 0.76]).toEqual([bank, true]);
    expect(nameScore("SHELL OIL", "Target")).toBe(0);
  });
  it("sets payments, transfers and fees aside", () => {
    expect(classify("AUTOPAY PAYMENT - THANK YOU", -5000, "card")).toBe("transfer");
    expect(classify("TARGET", -2199, "card", "Return")).toBe("refund");
    expect(classify("STATEMENT CREDIT", -500, "card")).toBe("income");
    expect(classify("INTEREST CHARGE ON PURCHASES", 912, "card")).toBe("fee");
    expect(classify("AMERICAN EXPRESS ACH PMT", 90000, "checking")).toBe("transfer");
    expect(classify("GEORGIA POWER BILL PAYMENT", 12000, "checking")).toBe("purchase");
  });
});

const charge = (id: string, date: string, cents: number, description: string, x: Partial<MatchCharge> = {}): MatchCharge => ({ id, accountId: "a", date, bought: false, cents, description, last4s: [], merchantId: null, ...x });
const receipt = (id: string, date: string, cents: number, merchantName: string, x: Partial<MatchReceipt> = {}): MatchReceipt => ({ id, date, cents, merchantId: merchantName, merchantName, last4: null, paymentMethod: null, tipCents: null, ...x });
const run = (c: MatchCharge[], r: MatchReceipt[], o = {}) => matchCharges(c, r, o).map((p) => `${p.chargeId}-${p.receiptId} ${p.state}${p.part ? " part" : ""}`);

describe("matching", () => {
  it("matches one clear answer by itself, a few days late", () => {
    expect(run([charge("c", "2026-12-20", 5412, "KROGER #420")], [receipt("r", "2026-12-18", 5412, "Kroger")])).toEqual(["c-r auto"]);
    expect(run([charge("c", "2026-12-26", 5412, "KROGER #420")], [receipt("r", "2026-12-18", 5412, "Kroger")])).toEqual([]);
    expect(run([charge("c", "2026-12-20", 5413, "KROGER #420", {})], [receipt("r", "2026-12-18", 5412, "Kroger", { tipCents: 100 })])).toEqual([]);
  });
  it("only suggests when the store doesn't fit, unless it learned the wording", () => {
    const r = [receipt("r", "2026-12-19", 5412, "Kroger")];
    expect(run([charge("c", "2026-12-20", 5412, "KRG FUEL CTR")], r)).toEqual(["c-r suggested"]);
    expect(run([charge("c", "2026-12-20", 5412, "KRG FUEL CTR", { merchantId: "Kroger" })], r)).toEqual(["c-r auto"]);
  });
  it("suggests when two are as likely, but not when the date settles it", () => {
    const r = [receipt("r1", "2026-12-18", 500, "Cafe"), receipt("r2", "2026-12-19", 500, "Cafe")];
    expect(run([charge("c", "2026-12-20", 500, "CAFE")], r)[0]).toMatch(/suggested/);
    expect(run([charge("c", "2026-12-19", 500, "CAFE", { bought: true })], r)).toEqual(["c-r2 auto"]);
  });
  it("pairs identical purchases on one day off", () => {
    const c = [charge("c1", "2026-12-19", 500, "CAFE"), charge("c2", "2026-12-19", 500, "CAFE")];
    expect(run(c, [receipt("r1", "2026-12-19", 500, "Cafe")])).toEqual(["c1-r1 auto"]);
    expect(run(c, [receipt("r1", "2026-12-19", 500, "Cafe"), receipt("r2", "2026-12-19", 500, "Cafe")])).toEqual(["c1-r1 auto", "c2-r2 auto"]);
  });
  it("uses the card, and never another card we know", () => {
    const r = [receipt("r", "2026-12-19", 5412, "Kroger", { last4: "4417" })];
    expect(run([charge("c", "2026-12-19", 5412, "KROGER", { last4s: ["4417"] })], r, { cards: new Set(["4417"]) })).toEqual(["c-r auto"]);
    expect(run([charge("c", "2026-12-19", 5412, "KROGER", { last4s: ["1111"] })], r, { cards: new Set(["4417", "1111"]) })).toEqual([]);
    // A phone's wallet prints its own number.
    expect(run([charge("c", "2026-12-19", 5412, "KROGER", { last4s: ["1111"] })], r, { cards: new Set(["1111"]) })).toEqual(["c-r auto"]);
    expect(run([charge("c", "2026-12-19", 5412, "KROGER")], [receipt("r", "2026-12-19", 5412, "Kroger", { paymentMethod: "cash" })])).toEqual([]);
  });
  it("gives the rest of an order longer to be charged", () => {
    const c = [charge("c", "2026-12-20", 3000, "WAYFAIR")];
    const r = (started: boolean) => [receipt("r", "2026-12-10", 3000, "Wayfair", { started })];
    expect(matchCharges(c, r(false))).toEqual([]);
    expect(matchCharges(c, r(true))).toMatchObject([{ chargeId: "c", receiptId: "r" }]);
    expect(matchCharges([{ ...c[0]!, description: "SHELL OIL" }], r(true))).toEqual([]);
  });
  it("suggests a tip, an order in parts, and a refund", () => {
    expect(run([charge("c", "2026-12-20", 6000, "CORNER CAFE")], [receipt("r", "2026-12-19", 5000, "Corner Cafe")])).toEqual(["c-r suggested"]);
    expect(run([charge("c", "2026-12-20", 7000, "CORNER CAFE")], [receipt("r", "2026-12-19", 5000, "Corner Cafe")])).toEqual([]);
    expect(run([charge("c1", "2026-12-20", 3000, "AMZN Mktp US*1"), charge("c2", "2026-12-24", 2500, "AMZN Mktp US*2")], [receipt("r", "2026-12-19", 5500, "Amazon")])).toEqual(["c1-r suggested part", "c2-r suggested part"]);
    expect(run([charge("c", "2026-12-20", -2199, "TARGET")], [receipt("r", "2026-12-19", -2199, "Target")])).toEqual(["c-r auto"]);
  });
  it("leaves a pair alone once someone said no", () => {
    const c = [charge("c", "2026-12-20", 5412, "KROGER")];
    const r = [receipt("r", "2026-12-19", 5412, "Kroger")];
    expect(run(c, r, { refused: new Set([pairKey("c", "r")]) })).toEqual([]);
  });
});
