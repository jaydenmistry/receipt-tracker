import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Group } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { cardNames, listUncharged } from "@/lib/bank";
import { formatDate, money } from "@/lib/format";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Receipts with no charge" };

export default async function UnchargedPage() {
  const user = await requireUser();
  const [list, names] = await Promise.all([listUncharged(user.id), cardNames(user.id)]);
  return (
    <>
      <PageHeader title="Receipts with no charge" back={{ href: "/bank", label: "Bank charges" }} />
      <PageBody narrow>
        {list.length === 0 ? (
          <p className="card px-4 py-10 text-center text-ink-2">Every card receipt has its charge.</p>
        ) : (
          <Group note="Only for days your uploads cover. Often the total was read wrong, or it was paid with another card.">
            {list.map((r) => (
              <Link key={r.id} href={`/receipts/${r.id}`} data-nav="forward" className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-surface-2 active:bg-surface-2">
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
                  <span className="min-w-0 flex-[1_1_7rem]">
                    <span className="block truncate text-body">{r.store ?? "Unknown store"}</span>
                    <span className="block truncate text-footnote text-ink-2">
                      {formatDate(r.date)}
                      {r.last4 && ` · ${names.get(r.last4) ?? `···· ${r.last4}`}`}
                    </span>
                  </span>
                  <span className="tnum shrink-0 text-body text-ink-2">{money(r.cents)}</span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
              </Link>
            ))}
          </Group>
        )}
      </PageBody>
    </>
  );
}
