import type { ReceiptStatus } from "@/lib/receipts/queries";

/** What happened to each receipt that was added, updated while it's being read. Pure, so it can be tested. */
export type Recent = {
  key: string;
  /** When it got on the list. */
  at: number;
} & (
  | { kind: "saved"; id: string; status: ReceiptStatus | null; /** The photo as it was taken: there before the server's small one. */ preview?: string | null }
  | { kind: "duplicate"; id: string }
  | { kind: "failed"; error: string }
  /** On the phone until there's a connection. `id` is its place in lib/client/upload-queue. */
  | { kind: "queued"; id: string; receipts: number }
);

export const isReading = (r: Recent): r is Extract<Recent, { kind: "saved" }> => r.kind === "saved" && (!r.status || r.status.status === "processing");

const savedIds = (list: Recent[]) => new Set(list.flatMap((r) => (r.kind === "saved" ? [r.id] : [])));

/** What was asked about, as it is now. Ones deleted since drop off the list. */
export function withStatuses(list: Recent[], asked: readonly string[], found: readonly ReceiptStatus[]): Recent[] {
  const by = new Map(found.map((f) => [f.id, f]));
  return list.flatMap((r) => (r.kind !== "saved" || !asked.includes(r.id) ? [r] : by.has(r.id) ? [{ ...r, status: by.get(r.id)! }] : []));
}

/** Being read before, and not any more. */
export function justDone(before: Recent[], after: Recent[]): ReceiptStatus[] {
  const was = new Set(before.filter(isReading).map((r) => r.id));
  return after.flatMap((r) => (r.kind === "saved" && r.status && r.status.status !== "processing" && was.has(r.id) ? [r.status] : []));
}

/** The app stays open for days: what isn't from today, or the last few hours if it's just past midnight, is over. */
const isOver = (at: number, now: number) => now - at > 3 * 3_600_000 && new Date(at).toDateString() !== new Date(now).toDateString();

/**
 * The server's list for today, put together with what this page knows, and the
 * rest underneath. It can be an old copy (going back brings one up), so it
 * never turns one that's done into one being read; only asking does.
 */
export function bringIn(list: Recent[], today: readonly ReceiptStatus[], now: number): Recent[] {
  const by = new Map(today.map((s) => [s.id, s]));
  const here = savedIds(list);
  return [
    ...list.flatMap((r) => {
      const theirs = r.kind === "saved" && by.get(r.id);
      if (theirs) return [theirs.status === "processing" && !isReading(r) ? r : { ...r, status: theirs }];
      return isReading(r) || r.kind === "queued" || !isOver(r.at, now) ? [r] : [];
    }),
    ...today.filter((s) => !here.has(s.id)).map((status): Recent => ({ key: status.id, at: now, kind: "saved", id: status.id, status })),
  ];
}

/** Receipts that are being read from now on: new ones, or ones with a new photo. */
export function startReading(list: Recent[], ids: readonly string[], now: number): Recent[] {
  const here = savedIds(list);
  return [
    ...ids.filter((id) => !here.has(id)).map((id): Recent => ({ key: id, at: now, kind: "saved", id, status: null })),
    ...list.map((r) => (r.kind === "saved" && ids.includes(r.id) ? { ...r, at: now, status: null, preview: null } : r)),
  ];
}
