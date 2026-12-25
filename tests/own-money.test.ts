import { describe, expect, it } from "vitest";
import { type CameIn, fromOthers, otherEnd } from "@/lib/bank/own";

const came = (description: string, cents: number, date = "2026-12-10", kind = "transfer"): CameIn => ({ description, cents, date, kind });
const out = (cents: number, date = "2026-12-10") => ({ cents, date });
const mine = new Set(["1111", "2222"]);

describe("money somebody else sent", () => {
  it("goes by the account the bank names", () => {
    expect([otherEnd("Online Transfer from SAV ...1111 transaction#:"), otherEnd("TRANSFER FROM XXXX2222"), otherEnd("Zelle payment from PAT LEE")]).toEqual(["1111", "2222", null]);
    const [own, theirs] = [came("Online Transfer from SAV ...1111", 5000), came("Online Transfer from CHK ...9999", 5000, "2026-12-11")];
    // The same amount from both, a day apart: only one of them is a move of their own.
    expect(fromOthers([theirs, own], [out(5000)], mine)).toEqual([theirs]);
    // It's theirs even if the other account's side hasn't arrived.
    expect(fromOthers([own], [], mine)).toEqual([]);
  });
  it("without a number, takes a transfer for a move if as much left another account around then, once each", () => {
    const [a, b] = [came("Online Transfer", 5000), came("Online Transfer", 5000, "2026-12-12")];
    expect(fromOthers([a, b], [out(5000)], mine)).toEqual([b]);
    expect(fromOthers([a], [out(5000, "2026-12-20"), out(4999)], mine)).toEqual([a]);
  });
  it("never takes a friend's payment for one", () => {
    const zelle = came("Zelle payment from PAT LEE", 2000, "2026-12-10", "income");
    expect(fromOthers([zelle], [out(2000)], mine)).toEqual([zelle]);
  });
});
