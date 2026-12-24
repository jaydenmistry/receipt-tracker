import Link from "next/link";
import { ViewTransition } from "react";
import { Avatar, PrivateBadge, RefundBadge, StatusBadge } from "@/components/Badges";
import { CategoryIcon } from "@/components/CategoryIcon";
import { LinkBusy } from "@/components/LinkBusy";
import { formatDate, money } from "@/lib/format";
import type { ReceiptRow } from "@/lib/receipts/queries";

/** One receipt in a list: the photo (or its category's icon), store, category, date, amount. */
export function ReceiptListItem({ r, className = "", showOwner = true }: { r: ReceiptRow; className?: string; showOwner?: boolean }) {
  return (
    <Link href={`/receipts/${r.id}`} data-nav="forward" draggable={false} className={`relative flex items-center gap-3 px-3 py-2.5 hover:bg-surface-2 sm:px-4 ${className}`}>
      <LinkBusy />
      {r.thumbId ? (
        // Shares its name with the photo on the receipt's page, which it grows into.
        <ViewTransition name={`receipt-photo-${r.id}`} share="morph" default="none">
          <img
            src={`/api/files/${r.thumbId}/thumb`}
            alt=""
            loading="lazy"
            draggable={false}
            className="size-11 shrink-0 rounded-xl border border-line bg-surface-2 object-cover object-top"
          />
        </ViewTransition>
      ) : (
        <CategoryIcon icon={r.categoryIcon} color={r.categoryColor} size="lg" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-callout font-medium">{r.merchantName ?? (r.status === "processing" ? "Reading…" : "Unknown store")}</span>
          {r.visibility === "private" && <PrivateBadge />}
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-footnote text-ink-2">
          {r.categoryName && (
            <span className="flex min-w-0 items-center gap-1.5">
              {r.thumbId && <CategoryIcon icon={r.categoryIcon} color={r.categoryColor} size="sm" />}
              <span className="truncate">{r.categoryName}</span>
            </span>
          )}
          <span className="shrink-0">{formatDate(r.purchaseDate)}</span>
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="tnum text-callout font-semibold">{money(r.totalCents)}</span>
        <div className="flex items-center gap-1.5">
          <StatusBadge status={r.status} />
          {r.status !== "needs_review" && (r.totalCents ?? 0) < 0 && <RefundBadge />}
          {r.returnedCents > 0 && <span className="chip bg-surface-2 text-ink-2">{r.returnedCents >= (r.totalCents ?? 0) ? "Returned" : "Part returned"}</span>}
          {showOwner &&
            (r.forPeople ? (
              <span className="flex -space-x-1.5">
                {r.forPeople.slice(0, 3).map((p, i) => (
                  <span key={i} className="flex rounded-full ring-2 ring-surface">
                    <Avatar name={p.name} color={p.color} size={20} />
                  </span>
                ))}
              </span>
            ) : (
              r.ownerName && <Avatar name={r.ownerName} color={r.ownerColor ?? "#64748b"} size={20} />
            ))}
        </div>
      </div>
    </Link>
  );
}
