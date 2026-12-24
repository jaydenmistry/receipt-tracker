import { describe, expect, it } from "vitest";
import { bringIn, isReading, type Recent, startReading, withStatuses } from "@/components/capture/recent";
import type { ReceiptStatus } from "@/lib/receipts/queries";

const st = (id: string, status = "filed"): ReceiptStatus => ({ id, status, merchantName: `Store ${id}`, totalCents: 100, retake: false, thumbId: null });
const saved = (id: string, status: ReceiptStatus | null = null): Recent => ({ key: `k${id}`, kind: "saved", id, status });
const ids = (l: Recent[]) => l.map((r) => (r.kind === "saved" ? r.id : r.kind));

describe("what was added", () => {
  it("counts as being read until the server says otherwise", () => {
    expect(isReading(saved("a"))).toBe(true);
    expect(isReading(saved("a", st("a", "processing")))).toBe(true);
    expect(isReading(saved("a", st("a", "needs_review")))).toBe(false);
    expect(isReading({ key: "x", kind: "queued", receipts: 1 })).toBe(false);
  });
  it("updates the ones asked about, and drops ones that are gone", () => {
    const l = withStatuses([saved("a"), saved("b"), saved("c")], ["a", "b"], [st("a")]);
    expect(ids(l)).toEqual(["a", "c"]);
    expect(isReading(l[0]!)).toBe(false);
  });
  it("takes the server's word when someone comes back, and adds the rest of today", () => {
    const l = bringIn([{ key: "q", kind: "queued", receipts: 2 }, saved("a", st("a", "needs_review"))], [st("a"), st("z")]);
    expect(ids(l)).toEqual(["queued", "a", "z"]);
    expect(l[1]).toMatchObject({ key: "ka", status: { status: "filed" } });
  });
  it("starts over with a new photo, where it is, and puts new ones on top", () => {
    const l = startReading([saved("a", st("a")), saved("b", st("b"))], ["b", "n"]);
    expect(ids(l)).toEqual(["n", "a", "b"]);
    expect(l.map(isReading)).toEqual([true, false, true]);
  });
});
