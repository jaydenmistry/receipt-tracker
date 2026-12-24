import { describe, expect, it } from "vitest";
import { bringIn, isReading, justDone, type Recent, startReading, withStatuses } from "@/components/capture/recent";
import type { ReceiptStatus } from "@/lib/receipts/queries";

const NOW = new Date(2026, 11, 24, 15, 0).getTime();
const HOUR = 3_600_000;
const st = (id: string, status = "filed"): ReceiptStatus => ({ id, status, merchantName: `Store ${id}`, totalCents: 100, retake: false, thumbId: null });
const saved = (id: string, status: ReceiptStatus | null = null, at = NOW): Recent => ({ key: `k${id}`, at, kind: "saved", id, status });
const queued = (at = NOW): Recent => ({ key: "q", at, kind: "queued", id: "q", receipts: 2 });
const ids = (l: Recent[]) => l.map((r) => (r.kind === "failed" ? r.kind : r.id));

describe("what was added", () => {
  it("counts as being read until the server says otherwise", () => {
    expect(isReading(saved("a"))).toBe(true);
    expect(isReading(saved("a", st("a", "processing")))).toBe(true);
    expect(isReading(saved("a", st("a", "needs_review")))).toBe(false);
    expect(isReading(queued())).toBe(false);
  });
  it("updates the ones asked about, and drops ones that are gone", () => {
    const l = withStatuses([saved("a"), saved("b"), saved("c")], ["a", "b"], [st("a")]);
    expect(ids(l)).toEqual(["a", "c"]);
    expect(isReading(l[0]!)).toBe(false);
  });
  it("notices each one that's done once, however the page heard of it", () => {
    const before = [saved("a"), saved("b", st("b", "processing")), saved("c", st("c")), queued()];
    const polled = withStatuses(before, ["a", "b"], [st("a", "needs_review"), st("b", "processing")]);
    expect(justDone(before, polled).map((s) => s.id)).toEqual(["a"]);
    const refreshed = bringIn(polled, [st("a", "needs_review"), st("b"), st("c"), st("new")], NOW);
    expect(justDone(polled, refreshed).map((s) => s.id)).toEqual(["b"]);
    expect(justDone(refreshed, refreshed)).toEqual([]);
  });
  it("takes the server's word when someone comes back, and adds the rest of today", () => {
    const l = bringIn([queued(), saved("a", st("a", "needs_review"))], [st("a"), st("z")], NOW);
    expect(ids(l)).toEqual(["q", "a", "z"]);
    expect(l[1]).toMatchObject({ key: "ka", status: { status: "filed" } });
  });
  it("isn't set back by an old copy of the list", () => {
    const before = [saved("a", st("a"))];
    const l = bringIn(before, [st("a", "processing")], NOW);
    expect(l).toEqual(before);
    // Asked directly, it is being read again: it got a new photo somewhere else.
    expect(isReading(withStatuses(l, ["a"], [st("a", "processing")])[0]!)).toBe(true);
  });
  it("keeps what the server's list doesn't have yet, but not yesterday's", () => {
    const l = bringIn([saved("new", st("new"), NOW - HOUR), saved("old", st("old"), NOW - 20 * HOUR), saved("stuck", null, NOW - 20 * HOUR), queued(NOW - 20 * HOUR)], [], NOW);
    expect(ids(l)).toEqual(["new", "stuck", "q"]);
    const midnight = new Date(2026, 11, 25, 0, 30).getTime();
    expect(ids(bringIn([saved("late", st("late"), midnight - HOUR), saved("early", st("early"), midnight - 5 * HOUR)], [], midnight))).toEqual(["late"]);
  });
  it("starts over with a new photo, where it is, and puts new ones on top", () => {
    const l = startReading([saved("a", st("a")), saved("b", st("b"))], ["b", "n"], NOW);
    expect(ids(l)).toEqual(["n", "a", "b"]);
    expect(l.map(isReading)).toEqual([true, false, true]);
  });
});
