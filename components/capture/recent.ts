import type { ReceiptStatus } from "@/lib/receipts/queries";

/** What happened to each receipt that was added, updated while it's being read. Pure, so it can be tested. */
export type Recent =
  | { key: string; kind: "saved"; id: string; status: ReceiptStatus | null; /** The photo as it was taken, until the server has a small one. */ preview?: string | null }
  | { key: string; kind: "duplicate"; id: string }
  | { key: string; kind: "failed"; error: string }
  | { key: string; kind: "queued"; receipts: number };

export const isReading = (r: Recent): r is Extract<Recent, { kind: "saved" }> => r.kind === "saved" && (!r.status || r.status.status === "processing");

/** What was asked about, as it is now. Ones deleted since drop off the list. */
export function withStatuses(list: Recent[], asked: readonly string[], found: readonly ReceiptStatus[]): Recent[] {
  const by = new Map(found.map((f) => [f.id, f]));
  return list.flatMap((r) => (r.kind !== "saved" || !asked.includes(r.id) ? [r] : by.has(r.id) ? [{ ...r, status: by.get(r.id)! }] : []));
}

/** The server's list for today, put together with what this page knows: its word on the ones both have, and the rest underneath. */
export function bringIn(list: Recent[], today: readonly ReceiptStatus[]): Recent[] {
  const by = new Map(today.map((s) => [s.id, s]));
  const here = new Set(list.flatMap((r) => (r.kind === "saved" ? [r.id] : [])));
  return [...list.map((r) => (r.kind === "saved" && by.has(r.id) ? { ...r, status: by.get(r.id)! } : r)), ...today.filter((s) => !here.has(s.id)).map((status): Recent => ({ key: status.id, kind: "saved", id: status.id, status }))];
}

/** Receipts that are being read from now on: new ones, or ones with a new photo. */
export function startReading(list: Recent[], ids: readonly string[]): Recent[] {
  const here = new Set(list.flatMap((r) => (r.kind === "saved" ? [r.id] : [])));
  return [...ids.filter((id) => !here.has(id)).map((id): Recent => ({ key: id, kind: "saved", id, status: null })), ...list.map((r) => (r.kind === "saved" && ids.includes(r.id) ? { ...r, status: null, preview: null } : r))];
}
