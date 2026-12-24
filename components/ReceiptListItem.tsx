import { Lock } from "lucide-react";
import Link from "next/link";
import { ViewTransition } from "react";
import { Avatar } from "@/components/Badges";
import { CategoryIcon } from "@/components/CategoryIcon";
import { LinkBusy } from "@/components/LinkBusy";
import { formatDay, money } from "@/lib/format";
import type { ReceiptRow } from "@/lib/receipts/queries";
import { STATUS_LABELS } from "@/lib/review";

/** What's worth saying about a receipt before its day and category. In words, never by color alone. */
function stateOf(r: ReceiptRow): { text: string; tone: string } | null {
  const text = STATUS_LABELS[r.status] ?? r.status;
  if (r.status === "needs_review") return { text, tone: "text-warn" };
  if (r.status === "failed") return { text, tone: "text-bad" };
  if (r.status === "processing") return { text, tone: "text-accent" };
  if ((r.totalCents ?? 0) < 0) return { text: "Refund", tone: "text-good" };
  if (r.returnedCents > 0) return { text: r.returnedCents >= (r.totalCents ?? 0) ? "Returned" : "Part returned", tone: "text-ink" };
  return null;
}

/** One receipt in a list: the photo (or its category's icon), the store, one line about it, and the amount. */
export function ReceiptListItem({
  r,
  today,
  underMonth = false,
  className = "",
  showOwner = true,
  beside = false,
  current = false,
  onNavigate,
}: {
  r: ReceiptRow;
  today: string;
  /** The heading above already says which month. */
  underMonth?: boolean;
  className?: string;
  showOwner?: boolean;
  /** In the list beside an open receipt: opening another one takes its place. */
  beside?: boolean;
  current?: boolean;
  onNavigate?: (e: { preventDefault: () => void }) => void;
}) {
  const state = stateOf(r);
  const rest = [r.purchaseDate && formatDay(r.purchaseDate, today, underMonth), r.categoryName].filter(Boolean).join(" · ");
  return (
    <Link
      // Beside the list it stays there, with the doubtful fields marked, rather than going off to its question.
      href={`/receipts/${r.id}${beside && r.status === "needs_review" ? "?edit=1" : ""}`}
      data-nav={beside ? "tab" : "forward"}
      data-row
      replace={beside}
      aria-current={current ? "page" : undefined}
      onNavigate={onNavigate}
      draggable={false}
      className={`relative flex min-h-16 items-center gap-3 px-3 py-2.5 sm:px-4 ${current ? "bg-accent-soft" : "hover:bg-surface-2"} ${beside ? "focus-visible:-outline-offset-2" : ""} ${className}`}
    >
      <LinkBusy />
      {r.thumbId && beside ? (
        <Thumb id={r.thumbId} />
      ) : r.thumbId ? (
        // Shares its name with the photo on the receipt's page, which it grows into.
        <ViewTransition name={`receipt-photo-${r.id}`} share="morph" default="none">
          <Thumb id={r.thumbId} />
        </ViewTransition>
      ) : (
        <CategoryIcon icon={r.categoryIcon} color={r.categoryColor} size="lg" />
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-callout font-medium">{r.merchantName ?? (r.status === "processing" ? "New receipt" : "Unknown store")}</span>
          {r.visibility === "private" && (
            <span className="shrink-0 text-ink-2" title="Private">
              <Lock size={13} strokeWidth={2.25} aria-hidden />
              <span className="sr-only">, private</span>
            </span>
          )}
        </span>
        <span className="mt-0.5 block truncate text-footnote text-ink-2">
          {state && <span className={`font-medium ${state.tone}`}>{state.text}</span>}
          {state && rest && " · "}
          {rest}
        </span>
        {r.found && (
          <span className="mt-0.5 flex items-baseline gap-1.5 text-footnote">
            <span className="min-w-0 truncate">{r.found.text}</span>
            {r.found.cents !== null && <span className="tnum shrink-0 text-ink-2">{money(r.found.cents)}</span>}
            {r.found.more > 0 && <span className="shrink-0 text-ink-2">+{r.found.more} more</span>}
          </span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        {r.totalCents !== null && <span className={`tnum text-callout font-semibold ${r.totalCents < 0 ? "text-good" : ""}`}>{money(r.totalCents)}</span>}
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
      </span>
    </Link>
  );
}

const Thumb = ({ id }: { id: string }) => <img src={`/api/files/${id}/thumb`} alt="" loading="lazy" draggable={false} className="size-11 shrink-0 rounded-xl border border-line bg-surface-2 object-cover object-top" />;
