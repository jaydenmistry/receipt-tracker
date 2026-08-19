import { addDays, addMonths } from "@/lib/receipts/derive";

/**
 * Recurring-charge detection from one merchant's purchase history. Pure.
 * "Recurring" = a steady rhythm; "subscription" = steady rhythm AND an
 * (almost) identical amount each time.
 */

export type Cadence = "weekly" | "monthly" | "quarterly" | "yearly";

export interface Occurrence {
  date: string;
  cents: number;
}

export interface Series {
  cadence: Cadence;
  avgAmountCents: number;
  lastAmountCents: number;
  lastDate: string;
  nextExpected: string;
  occurrences: number;
  isSubscription: boolean;
}

const CADENCES: { cadence: Cadence; min: number; max: number; minCount: number }[] = [
  { cadence: "weekly", min: 6, max: 8, minCount: 4 },
  { cadence: "monthly", min: 26, max: 35, minCount: 3 },
  { cadence: "quarterly", min: 84, max: 98, minCount: 3 },
  { cadence: "yearly", min: 350, max: 380, minCount: 2 },
];

function days(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export function detectSeries(input: Occurrence[], today: string): Series | null {
  // One charge per day at most (a split payment is still one visit).
  const byDay = new Map<string, number>();
  for (const o of input) if (o.cents > 0) byDay.set(o.date, (byDay.get(o.date) ?? 0) + o.cents);
  const occ = [...byDay.entries()].map(([date, cents]) => ({ date, cents })).sort((a, b) => a.date.localeCompare(b.date));
  if (occ.length < 2) return null;

  const gaps = occ.slice(1).map((o, i) => days(occ[i]!.date, o.date));
  const typical = median(gaps);
  const fit = CADENCES.find((c) => typical >= c.min && typical <= c.max);
  if (!fit || occ.length < fit.minCount) return null;
  // Most gaps must follow the rhythm (one skipped or doubled month is fine).
  const onBeat = gaps.filter((g) => g >= fit.min && g <= fit.max).length;
  if (onBeat / gaps.length < 0.7) return null;

  const last = occ[occ.length - 1]!;
  // Gone quiet for more than two cycles: it has probably stopped.
  if (days(last.date, today) > typical * 2 + 7) return null;

  const amounts = occ.map((o) => o.cents);
  const recent = amounts.slice(-6);
  const avg = Math.round(recent.reduce((a, b) => a + b, 0) / recent.length);
  const min = Math.min(...recent);
  const max = Math.max(...recent);
  const next =
    fit.cadence === "monthly"
      ? addMonths(last.date, 1)
      : fit.cadence === "quarterly"
        ? addMonths(last.date, 3)
        : fit.cadence === "yearly"
          ? addMonths(last.date, 12)
          : addDays(last.date, 7);

  return {
    cadence: fit.cadence,
    avgAmountCents: avg,
    lastAmountCents: last.cents,
    lastDate: last.date,
    nextExpected: next,
    occurrences: occ.length,
    isSubscription: max - min <= Math.max(50, Math.round(avg * 0.05)),
  };
}

/** Rough monthly cost, for "your subscriptions cost $X/month". */
export function monthlyCost(s: Pick<Series, "cadence" | "avgAmountCents">): number {
  const factor = s.cadence === "weekly" ? 52 / 12 : s.cadence === "monthly" ? 1 : s.cadence === "quarterly" ? 1 / 3 : 1 / 12;
  return Math.round(s.avgAmountCents * factor);
}
