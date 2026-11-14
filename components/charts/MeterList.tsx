import Link from "next/link";
import type { ReactNode } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { money } from "@/lib/format";

/**
 * A meter list: one row per category. With a budget the bar is spent ÷ budget
 * and its fill carries severity (accent → amber at 80% → red over 100%) on a
 * track of the same ramp. Without one, bars are ranked against the biggest
 * row, in one hue. The row's icon and name carry identity; text stays in
 * text colors.
 */

export interface MeterRow {
  key: string;
  name: string;
  icon: string;
  color: string;
  cents: number;
  budgetCents: number | null;
  href?: string;
  /** Control shown at the row's right edge (outside the link); wraps below when it grows. */
  aside?: ReactNode;
}

function tone(pct: number) {
  if (pct > 100) return { fill: "bg-bad", track: "bg-bad-soft", text: "text-bad" };
  if (pct >= 80) return { fill: "bg-warn", track: "bg-warn-soft", text: "text-warn" };
  return { fill: "bg-accent", track: "bg-accent-soft", text: "text-ink-2" };
}

export function MeterList({ rows, emptyText }: { rows: MeterRow[]; emptyText: string }) {
  if (rows.length === 0) return <p className="py-4 text-callout text-ink-3">{emptyText}</p>;
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.cents)));
  return (
    <ul className="space-y-3">
      {rows.map((r) => {
        const budgeted = r.budgetCents !== null && r.budgetCents > 0;
        const pct = budgeted ? Math.round((r.cents / r.budgetCents!) * 100) : Math.round((Math.max(0, r.cents) / max) * 100);
        const t = budgeted ? tone(pct) : { fill: "bg-accent", track: "bg-transparent", text: "text-ink-2" };
        const detail = budgeted ? `${money(r.cents)} of ${money(r.budgetCents, { whole: true })} budget (${pct}%)` : money(r.cents);
        const body = (
          <>
            <CategoryIcon icon={r.icon} color={r.color} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-callout">{r.name}</span>
                <span className="tnum shrink-0 text-callout font-medium">{money(r.cents, { whole: true })}</span>
              </div>
              <div className={`mt-1.5 h-2 overflow-hidden rounded-full ${t.track}`}>
                <div className={`h-full rounded-full ${t.fill}`} style={{ width: `${Math.min(100, Math.max(pct, r.cents > 0 ? 2 : 0))}%` }} />
              </div>
              {budgeted && (
                <p className={`mt-1 text-footnote ${t.text}`}>
                  {pct > 100 ? `${money(r.cents - r.budgetCents!, { whole: true })} over` : `${money(r.budgetCents! - r.cents, { whole: true })} left`} of {money(r.budgetCents, { whole: true })}
                </p>
              )}
            </div>
          </>
        );
        return (
          <li key={r.key} title={detail} className="flex flex-wrap items-start gap-x-1">
            {r.href ? (
              <Link href={r.href} className="-mx-2 flex min-w-0 flex-1 items-start gap-3 rounded-xl px-2 py-1 hover:bg-surface-2">
                {body}
              </Link>
            ) : (
              <div className="flex min-w-0 flex-1 items-start gap-3">{body}</div>
            )}
            {r.aside}
          </li>
        );
      })}
    </ul>
  );
}
