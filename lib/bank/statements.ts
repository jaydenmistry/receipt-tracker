import { addDays } from "@/lib/receipts/derive";

/** A card's statements, by the day they close, and how much of each charge someone else pays back. Pure and client-safe. */

const pad = (n: number) => String(n).padStart(2, "0");
/** The closing day in one month: the last day, where there's no 31st. */
const closeIn = (year: number, month: number, closingDay: number) => `${year}-${pad(month)}-${pad(Math.min(closingDay, new Date(Date.UTC(year, month, 0)).getUTCDate()))}`;
const parts = (iso: string) => iso.split("-").map(Number) as [number, number, number];

/** When the statement closes that a charge is on: the first closing day from the day it posted. */
export function closesOn(posted: string, closingDay: number): string {
  const [y, m] = parts(posted);
  const here = closeIn(y, m, closingDay);
  return posted <= here ? here : m === 12 ? closeIn(y + 1, 1, closingDay) : closeIn(y, m + 1, closingDay);
}

/** Its first day: the one after the statement before it closed. */
export function opensOn(closes: string, closingDay: number): string {
  const [y, m] = parts(closes);
  return addDays(m === 1 ? closeIn(y - 1, 12, closingDay) : closeIn(y, m - 1, closingDay), 1);
}

/** The same statement once the card closes on another day: the nearest one, the same way for every month. */
export function movedTo(closes: string, was: number, closingDay: number): string {
  const [y, m] = parts(closes);
  const at = new Date(Date.UTC(y, m - 1 + (closingDay - was > 15 ? -1 : closingDay - was < -15 ? 1 : 0), 1));
  return closeIn(at.getUTCFullYear(), at.getUTCMonth() + 1, closingDay);
}

/**
 * How much of a charge its holder pays for themselves: what they said, or
 * else what other people on its receipt owe them already. Never more than the
 * charge, and on a refund it's the money they keep.
 */
export function keptOf(cents: number, said: number | null, others = 0): number {
  const kept = said ?? others;
  return cents < 0 ? Math.max(cents, Math.min(0, kept)) : Math.min(cents, Math.max(0, kept));
}

/** Split with friends, evenly: what isn't theirs. The odd cent stays with whoever paid. */
export const evenlyWith = (cents: number, people: number): number => Math.trunc(cents / people) * (people - 1);

/** "2nd" */
export const nth = (n: number): string => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;
