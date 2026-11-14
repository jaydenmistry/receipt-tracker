"use client";

import { Table2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { formatMonth, money } from "@/lib/format";

/**
 * Spending per month as columns. One series, so emphasis rather than color:
 * the highlighted month in the accent, the rest in a quiet gray. Value printed
 * on the highlighted column only; every column shows a tooltip on hover or
 * focus, and on touch a tap pins it (tap again or elsewhere to let go). A
 * table view carries all the numbers, and a sentence sums them up for screen
 * readers.
 */

export interface MonthPoint {
  month: string; // YYYY-MM
  cents: number;
}

function niceStep(max: number): number {
  const raw = max / 3;
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

function compactDollars(cents: number): string {
  const d = cents / 100;
  if (Math.abs(d) >= 10_000) return `$${Math.round(d / 1000)}K`;
  if (Math.abs(d) >= 1000) return `$${(d / 1000).toFixed(d % 1000 === 0 ? 0 : 1)}K`;
  return `$${Math.round(d)}`;
}

const shortMonth = (m: string) => new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));

export function MonthColumns({ data, highlight, title }: { data: MonthPoint[]; highlight: string; title: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const id = useId();
  const plot = useRef<HTMLDivElement>(null);
  const pointer = useRef("mouse");
  const shown = hover ?? pinned;

  // A pinned tooltip lets go on a tap anywhere else.
  useEffect(() => {
    if (pinned === null) return;
    const away = (e: PointerEvent) => {
      if (!plot.current?.contains(e.target as Node)) setPinned(null);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [pinned]);
  const max = Math.max(0, ...data.map((d) => d.cents));
  const step = niceStep(max || 10_000);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const pct = (c: number) => (Math.max(0, c) / top) * 100;
  const summary = (() => {
    if (data.length === 0) return "";
    const sorted = [...data].sort((a, b) => b.cents - a.cents);
    const hi = sorted[0]!;
    const lo = sorted[sorted.length - 1]!;
    const now = data.find((d) => d.month === highlight);
    return `Highest: ${formatMonth(hi.month)}, ${money(hi.cents, { whole: true })}. Lowest: ${formatMonth(lo.month)}, ${money(lo.cents, { whole: true })}.${now ? ` ${formatMonth(now.month)}: ${money(now.cents, { whole: true })}.` : ""}`;
  })();

  return (
    <figure className="card p-4" aria-labelledby={`${id}-t`}>
      <figcaption className="mb-3 flex items-center justify-between">
        <span id={`${id}-t`} className="text-headline">
          {title}
        </span>
        <button type="button" className="pressable -my-2 -mr-2 flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-footnote font-medium text-accent" aria-pressed={table} onClick={() => setTable((t) => !t)}>
          <Table2 size={15} aria-hidden /> {table ? "Chart" : "Table"}
        </button>
      </figcaption>
      <p className="sr-only">{summary}</p>

      {table ? (
        <table className="w-full text-callout">
          <thead>
            <tr className="text-left text-ink-2">
              <th className="py-1 font-medium">Month</th>
              <th className="py-1 text-right font-medium">Spent</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.month} className="border-t border-line">
                <td className="py-1.5">{formatMonth(d.month)}</td>
                <td className="tnum py-1.5 text-right">{money(d.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="flex gap-2">
          {/* y axis */}
          <div className="relative h-40 w-10 shrink-0 text-[11px] text-ink-3">
            {ticks.map((t) => (
              <span key={t} className="tnum absolute right-0 translate-y-1/2" style={{ bottom: `${pct(t)}%` }}>
                {compactDollars(t)}
              </span>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div ref={plot} className="relative h-40" onPointerDown={(e) => (pointer.current = e.pointerType)} onPointerLeave={(e) => e.pointerType === "mouse" && setHover(null)}>
              {ticks.map((t) => (
                <div key={t} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${pct(t)}%` }} aria-hidden />
              ))}
              <div className="absolute inset-0 flex items-end">
                {data.map((d, i) => {
                  const hl = d.month === highlight;
                  const h = pct(d.cents);
                  return (
                    <button
                      key={d.month}
                      type="button"
                      className="relative flex h-full flex-1 cursor-default items-end justify-center rounded-lg outline-offset-[-2px]"
                      aria-label={`${formatMonth(d.month)}: ${money(d.cents)}`}
                      onPointerEnter={(e) => e.pointerType === "mouse" && setHover(i)}
                      onClick={(e) => {
                        // Touch and pen pin the tooltip; a mouse already has it from hovering.
                        if (e.detail > 0 && pointer.current !== "mouse") setPinned((p) => (p === i ? null : i));
                      }}
                      onFocus={(e) => e.currentTarget.matches(":focus-visible") && setHover(i)}
                      onBlur={() => setHover(null)}
                    >
                      <span
                        className={`block w-[60%] max-w-6 rounded-t-[4px] transition-[filter,background-color] ${hl ? `bg-accent ${shown === i ? "brightness-110" : ""}` : shown === i ? "bg-ink-3" : "bg-viz-muted"}`}
                        style={{ height: `${h}%`, minHeight: d.cents > 0 ? 2 : 0 }}
                      />
                      {hl && shown !== i && d.cents > 0 && (
                        <span className="tnum absolute text-caption font-semibold whitespace-nowrap text-ink" style={{ bottom: `calc(${h}% + 4px)` }}>
                          {money(d.cents, { whole: true })}
                        </span>
                      )}
                      {shown === i && (
                        <span
                          role="tooltip"
                          className="card pointer-events-none absolute z-10 px-2.5 py-1.5 text-left whitespace-nowrap"
                          style={{ bottom: `calc(${Math.min(h, 70)}% + 6px)` }}
                        >
                          <span className="tnum block text-callout font-semibold text-ink">{money(d.cents)}</span>
                          <span className="block text-caption text-ink-2">{formatMonth(d.month)}</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="mt-1.5 flex text-center text-[11px] text-ink-3">
              {data.map((d) => (
                <span key={d.month} className={`flex-1 ${d.month === highlight ? "font-semibold text-ink-2" : ""}`}>
                  {shortMonth(d.month)}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </figure>
  );
}
