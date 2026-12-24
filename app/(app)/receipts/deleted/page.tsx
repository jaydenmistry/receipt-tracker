import { Trash2 } from "lucide-react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { env } from "@/lib/env";
import { formatDate, money, relativeDays } from "@/lib/format";
import { KEPT_DAYS } from "@/lib/receipts/access";
import { todayIso } from "@/lib/receipts/extract";
import { deletedReceipts } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { Restore } from "./Restore";

export const metadata = { title: "Recently deleted" };

export default async function DeletedPage() {
  const user = await requireUser("member");
  const rows = await deletedReceipts(user.id);
  const today = todayIso(env.timezone);
  const when = (d: Date) => {
    const days = relativeDays(todayIso(env.timezone, d), today);
    return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  };
  return (
    <>
      <PageHeader title="Recently deleted" subtitle={rows.length ? `You can bring a receipt back for ${KEPT_DAYS} days.` : undefined} back={{ href: "/receipts", label: "Receipts" }} />
      <PageBody narrow>
        {rows.length === 0 ? (
          <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
            <Trash2 size={32} className="text-ink-3" aria-hidden />
            <p className="text-ink-2">Nothing was deleted in the last {KEPT_DAYS} days.</p>
          </div>
        ) : (
          <ul className="card divide-y divide-line overflow-hidden">
            {rows.map((r) => (
              // With large text the button drops under the receipt instead of squeezing it.
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                {r.thumbId ? <img src={`/api/files/${r.thumbId}/thumb`} alt="" loading="lazy" className="size-11 shrink-0 rounded-xl border border-line bg-surface-2 object-cover object-top" /> : <CategoryIcon icon={r.categoryIcon} color={r.categoryColor} size="lg" />}
                <span className="min-w-0 flex-[1_1_7rem]">
                  <span className="block truncate text-body">{r.merchantName ?? "Unknown store"}</span>
                  <span className="tnum block text-footnote text-ink-2">
                    {[money(r.totalCents), r.purchaseDate && formatDate(r.purchaseDate)].filter(Boolean).join(" · ")}
                  </span>
                  <span className="block text-footnote text-ink-2">
                    Deleted {when(r.deletedAt)}
                    {r.by && ` by ${r.byId === user.id ? "you" : r.by.split(" ")[0]}`}
                  </span>
                </span>
                <Restore id={r.id} name={r.merchantName ?? "The receipt"} />
              </li>
            ))}
          </ul>
        )}
      </PageBody>
    </>
  );
}
