"use client";

import { useEffect, useRef, useState } from "react";
import { formatDate, money } from "@/lib/format";

/**
 * What one item cost over time, a line per store. Tap or hover anywhere and
 * the nearest purchase shows its price, store and date. The axis doesn't start
 * at zero: these are positions, not bars, and small moves are the point. The
 * purchase list under the chart carries every number.
 */

export interface PriceSeries {
  id: string;
  name: string;
  points: { key: string; date: string; cents: number }[];
}

/** MAX_SERIES of them (lib/products/prices.ts). */
const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

function scale(values: number[]) {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max((hi - lo) * 0.15, hi * 0.04, 5);
  const raw = (hi - lo + pad * 2) / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((n) => n * pow).find((s) => s >= raw)!);
  const min = Math.max(0, Math.floor((lo - pad) / step) * step);
  const max = Math.ceil((hi + pad) / step) * step;
  return { min, max, ticks: Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step) };
}

export function PriceHistory({ series, note }: { series: PriceSeries[]; note?: React.ReactNode }) {
  const plot = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<{ s: number; p: number } | null>(null);
  const [pinned, setPinned] = useState(false);

  // A pinned tooltip lets go on a tap anywhere else.
  useEffect(() => {
    if (!pinned) return;
    const away = (e: PointerEvent) => {
      if (plot.current?.contains(e.target as Node)) return;
      setPinned(false);
      setShown(null);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [pinned]);

  const all = series.flatMap((s) => s.points);
  const first = Math.min(...all.map((p) => day(p.date)));
  const last = Math.max(...all.map((p) => day(p.date)));
  const { min, max, ticks } = scale(all.map((p) => p.cents));
  const x = (date: string) => (last === first ? 50 : ((day(date) - first) / (last - first)) * 100);
  const y = (cents: number) => ((max - cents) / (max - min)) * 100;

  const nearest = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    let best: { s: number; p: number } | null = null;
    let d = Number.POSITIVE_INFINITY;
    series.forEach((s, si) =>
      s.points.forEach((p, pi) => {
        // Sideways distance counts for more: people aim at a date.
        const dx = (x(p.date) / 100) * box.width - (e.clientX - box.left);
        const dy = (y(p.cents) / 100) * box.height - (e.clientY - box.top);
        const dist = dx * dx * 4 + dy * dy;
        if (dist < d) [d, best] = [dist, { s: si, p: pi }];
      }),
    );
    return best;
  };

  const dates = all.map((p) => p.date).sort();
  const tip = shown && series[shown.s]?.points[shown.p] ? { ...series[shown.s]!.points[shown.p]!, store: series[shown.s]!.name, color: COLORS[shown.s]! } : null;
  const summary = series.map((s) => `${s.name}: ${money(s.points[0]!.cents)} on ${formatDate(s.points[0]!.date)}, ${money(s.points.at(-1)!.cents)} on ${formatDate(s.points.at(-1)!.date)}.`).join(" ");

  return (
    <figure className="card p-4">
      <figcaption className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="mr-auto text-headline">Price of one</span>
        {series.length > 1 &&
          series.map((s, i) => (
            <span key={s.id} className="inline-flex items-center gap-1.5 text-footnote text-ink-2">
              <span className="size-2.5 rounded-full" style={{ background: COLORS[i] }} aria-hidden />
              {s.name}
            </span>
          ))}
      </figcaption>
      <p className="sr-only">{summary}</p>
      <div className="flex gap-2" aria-hidden>
        <div className="relative h-44 w-11 shrink-0 text-[11px] text-ink-3">
          {ticks.map((t) => (
            <span key={t} className="tnum absolute right-0 -translate-y-1/2" style={{ top: `${y(t)}%` }}>
              {money(t)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1 pr-1.5">
          <div
            ref={plot}
            data-testid="price-plot"
            className="relative h-44 touch-pan-y"
            onPointerMove={(e) => e.pointerType === "mouse" && setShown(nearest(e))}
            onPointerLeave={(e) => e.pointerType === "mouse" && setShown(null)}
            onPointerUp={(e) => {
              if (e.pointerType === "mouse") return;
              setShown(nearest(e));
              setPinned(true);
            }}
          >
            {ticks.map((t) => (
              <div key={t} className="absolute inset-x-0 border-t border-line" style={{ top: `${y(t)}%` }} />
            ))}
            {tip && <div className="absolute inset-y-0 w-px bg-ink-3/50" style={{ left: `${x(tip.date)}%` }} />}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
              {series.map((s, i) => (
                <polyline
                  key={s.id}
                  points={s.points.map((p) => `${x(p.date)},${y(p.cents)}`).join(" ")}
                  fill="none"
                  stroke={COLORS[i]}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
            {series.map((s, i) =>
              s.points.map((p, j) => (
                <span
                  key={p.key}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface ${shown?.s === i && shown.p === j ? "size-3" : "size-2"}`}
                  style={{ left: `${x(p.date)}%`, top: `${y(p.cents)}%`, background: COLORS[i] }}
                />
              )),
            )}
            {tip && (
              <div
                className="card pointer-events-none absolute z-10 px-2.5 py-1.5 whitespace-nowrap"
                style={{
                  top: `${y(tip.cents)}%`,
                  left: `${x(tip.date)}%`,
                  // Kept inside the plot: it hangs off whichever side has room.
                  transform: `translate(${x(tip.date) > 50 ? "calc(-100% - 10px)" : "10px"}, ${y(tip.cents) > 50 ? "-100%" : "0"})`,
                }}
              >
                <span className="tnum block text-callout font-semibold text-ink">{money(tip.cents)}</span>
                <span className="flex items-center gap-1.5 text-caption text-ink-2">
                  <span className="size-2 rounded-full" style={{ background: tip.color }} />
                  {tip.store} · {formatDate(tip.date)}
                </span>
              </div>
            )}
          </div>
          <div className="mt-1.5 flex justify-between text-[11px] text-ink-3">
            <span>{formatDate(dates[0])}</span>
            {last !== first && <span>{formatDate(dates.at(-1))}</span>}
          </div>
        </div>
      </div>
      {note && <p className="mt-3 text-footnote text-ink-2">{note}</p>}
    </figure>
  );
}
