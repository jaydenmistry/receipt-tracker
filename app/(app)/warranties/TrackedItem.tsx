import { RotateCcw, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { formatDate, relativeDays } from "@/lib/format";
import type { Tracked } from "./tracked";
import { TrackAgain, TrackingButtons } from "./WarrantyControls";

/** Only once it's getting close: until then the date says enough. */
function DaysChip({ days }: { days: number }) {
  if (days > 60) return null;
  const tone = days <= 7 ? "bg-warn-soft text-warn" : "bg-surface-2 text-ink-2";
  return <span className={`chip mt-0.5 shrink-0 ${tone}`}>{days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days} days left`}</span>;
}

/** Something that can still go back to its store, or that's under warranty. */
export function TrackedItem({ r, kind, today, editable }: { r: Tracked; kind: "return" | "warranty"; today: string; editable: boolean }) {
  const date = kind === "return" ? r.returnBy! : r.warrantyUntil!;
  return (
    // A container query in rem: when large text makes the row cramped, the days move under the name.
    <li className="@container py-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
        <span className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl ${kind === "return" ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent"}`}>
          {kind === "return" ? <RotateCcw size={17} aria-hidden /> : <ShieldCheck size={17} aria-hidden />}
        </span>
        <Link href={`/receipts/${r.receiptId}`} data-nav="forward" className="min-w-0 flex-1 @max-[18rem]:min-w-[60%]">
          <span className="line-clamp-2 text-callout font-medium">{r.itemName}</span>
          <span className="block text-footnote text-ink-2">
            {r.merchant ?? "Unknown store"} · {kind === "return" ? `return by ${formatDate(date, "day")}` : `until ${formatDate(date, "month")}`}
          </span>
        </Link>
        <DaysChip days={relativeDays(today, date)} />
      </div>
      {editable && kind === "return" && (
        <div className="mt-2.5 sm:pl-12">
          <TrackingButtons id={r.id} part="return" />
        </div>
      )}
    </li>
  );
}

/** One that's over: returned, kept, or its time ran out. */
export function PastItem({ r, editable }: { r: Tracked; editable: boolean }) {
  return (
    <li className="flex items-center gap-3 py-2 text-callout text-ink-2">
      <Link href={`/receipts/${r.receiptId}`} className="min-w-0 flex-1 truncate">
        {r.itemName} · {r.merchant ?? "Unknown store"}
        {r.wentBack || r.status === "returned" ? " · returned" : r.returnClosedAt ? " · kept" : ""}
      </Link>
      {!r.wentBack && (r.status !== "active" || r.returnClosedAt) && editable && <TrackAgain id={r.id} />}
    </li>
  );
}
