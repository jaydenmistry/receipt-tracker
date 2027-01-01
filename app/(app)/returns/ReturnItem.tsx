import { ChevronRight, Lock, RotateCcw } from "lucide-react";
import Link from "next/link";
import { LinkBusy } from "@/components/LinkBusy";
import { formatDate, money, plural, relativeDays } from "@/lib/format";
import type { ReturnRow } from "@/lib/send-backs";

const DONE = { refunded: "Refunded", replaced: "Replaced", kept: "Kept after all", given_up: "No refund" } as const;

/** What to say about it in a list: the question it has, or where it stands. */
export function standing(x: ReturnRow, today: string): { text: string; chip: string | null; tone: "warn" | "good" | "plain" } {
  const amount = x.expectedCents ? money(x.expectedCents) : null;
  if (x.asks === "again") return { text: `${x.store ?? "The store"} charged ${x.refundedCents ? money(x.refundedCents) : "it"} again`, chip: null, tone: "warn" };
  if (x.outcome) return { text: [DONE[x.outcome], x.outcome === "refunded" && x.refundedCents && money(x.refundedCents), x.closedOn && formatDate(x.closedOn, "day")].filter(Boolean).join(" · "), chip: null, tone: x.outcome === "refunded" ? "good" : "plain" };
  if (x.asks === "found") return { text: `${x.store ?? "The store"} gave back ${x.foundCents ? money(x.foundCents) : "money"}. For this?`, chip: null, tone: "warn" };
  if (x.asks === "which") return { text: "Which return is this receipt for?", chip: null, tone: "warn" };
  if (x.stage === "waiting") {
    const waited = relativeDays(x.droppedOn!, today);
    const so = waited <= 0 ? "Today" : plural(waited, "day");
    if (x.asks === "ask") return { text: "Has the refund come?", chip: so, tone: "warn" };
    if (x.asks === "late") return { text: `${x.store ?? "The store"} still owes ${amount ?? "a refund"}`, chip: so, tone: "warn" };
    return { text: [`Dropped off ${formatDate(x.droppedOn, "day")}`, amount].filter(Boolean).join(" · "), chip: so, tone: "plain" };
  }
  const place = x.takeTo ? `Take it to ${x.takeTo}` : x.store ? `Back to ${x.store}` : "Has to go back";
  if (!x.sendBy) return { text: place, chip: null, tone: "plain" };
  const left = relativeDays(today, x.sendBy);
  if (left < 0) return { text: `Did it go back? The last day was ${formatDate(x.sendBy, "day")}`, chip: null, tone: "warn" };
  return { text: `${place} by ${formatDate(x.sendBy, "day")}`, chip: left === 0 ? "Today" : left === 1 ? "Tomorrow" : `${left} days`, tone: left <= 7 ? "warn" : "plain" };
}

/** One return in a list: its slip, what it is, and where it stands. */
export function ReturnItem({ x, today }: { x: ReturnRow; today: string }) {
  const { text, chip, tone } = standing(x, today);
  return (
    // A container query in rem: when large text makes the row cramped, the days move under the name.
    <Link href={`/returns/${x.id}`} data-nav="forward" className="@container relative flex min-h-16 items-center gap-3 px-4 py-2.5 hover:bg-surface-2 active:bg-surface-2">
      <LinkBusy />
      {x.thumbId ? (
        <img src={`/api/files/${x.thumbId}/thumb`} alt="" loading="lazy" className="h-14 w-11 shrink-0 rounded-lg border border-line bg-surface-2 object-cover object-top" />
      ) : (
        <span className="flex h-14 w-11 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-ink-2">
          <RotateCcw size={19} aria-hidden />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 flex-[1_1_9rem]">
          <span className="line-clamp-2 text-body">{x.title}</span>
          <span className={`block text-footnote ${tone === "warn" && !chip ? "font-medium text-warn" : tone === "good" ? "text-good" : "text-ink-2"}`}>
            {x.isPrivate && <Lock size={12} className="mr-1 mb-0.5 inline" aria-label="Private" />}
            {text}
          </span>
        </span>
        {chip && (
          <span className={`chip shrink-0 ${tone === "warn" ? "bg-warn-soft text-warn" : "bg-surface-2 text-ink-2"}`}>
            {chip}
            {x.stage === "to_drop" && chip.endsWith("days") && <span className="sr-only"> left</span>}
          </span>
        )}
      </span>
      <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
    </Link>
  );
}
