import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CategoryIcon } from "@/components/CategoryIcon";
import { MonthColumns } from "@/components/charts/MonthColumns";
import { Group, Row } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { PriceChange } from "@/components/PriceChange";
import { ReceiptListItem } from "@/components/ReceiptListItem";
import { env } from "@/lib/env";
import { formatDate, money, plural } from "@/lib/format";
import { latestAt } from "@/lib/products/prices";
import { todayIso } from "@/lib/receipts/extract";
import { listReceipts } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { shiftMonth } from "@/lib/spending/allocate";
import { getStore, listStores, OFTEN, oftenBought } from "@/lib/stores";
import { StoreControls } from "./StoreControls";

export const metadata = { title: "Store" };

const MONTHS = 6;
const RECENT = 5;

export default async function StorePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const store = await getStore(user.id, id);
  if (!store) notFound();
  const today = todayIso(env.timezone);
  const month = today.slice(0, 7);
  const editable = user.role !== "viewer";
  const [often, recent, all] = await Promise.all([
    oftenBought({ viewerId: user.id }, store.id),
    listReceipts(user.id, { store: store.id }, 1, RECENT),
    editable ? listStores(user.id, month.slice(0, 4)) : [],
  ]);
  const months = Array.from({ length: MONTHS }, (_, i) => shiftMonth(month, i - MONTHS + 1)).map((m) => ({ month: m, cents: store.byMonth.get(m) ?? 0 }));
  const items = often.flatMap((p) => {
    const at = latestAt(p.points, store.id);
    return at ? [{ ...p, at }] : [];
  });

  return (
    <>
      <PageHeader
        title={store.name}
        subtitle={`${plural(store.visits, "visit")} · last on ${formatDate(store.lastDate)}`}
        back={{ href: "/stores", label: "Stores" }}
        actions={editable && <StoreControls id={store.id} name={store.name} others={all.filter((s) => s.id !== store.id).map((s) => ({ id: s.id, name: s.name, detail: plural(s.visits, "visit") }))} />}
      />
      <PageBody className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-6">
        <div className="space-y-6">
          <Group title="Spending" id="g-spending">
            <Row label="Total">
              <span className="tnum">{money(store.totalCents)}</span>
            </Row>
            <Row label="Average visit">
              <span className="tnum">{money(Math.round(store.totalCents / store.visits))}</span>
            </Row>
            {store.category && (
              <Row label="Usually">
                <span className="inline-flex items-center gap-2">
                  <CategoryIcon icon={store.category.icon} color={store.category.color} size="sm" />
                  {store.category.name}
                </span>
              </Row>
            )}
          </Group>
          {months.some((m) => m.cents > 0) && <MonthColumns data={months} highlight={month} title="By month" />}
        </div>
        <div className="mt-6 space-y-6 lg:mt-0">
          {items.length > 0 && (
            <Group title="Often bought" id="g-often" note={`Things on ${OFTEN} or more receipts, with what one cost last time.`}>
              {items.map((p) => (
                <Link key={p.id} href={`/items/${p.id}`} data-nav="forward" className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-surface-2 active:bg-surface-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body">{p.name}</span>
                    <span className="block truncate text-footnote text-ink-2">
                      {p.size}
                      {p.size && p.at.changeCents !== null && " · "}
                      <PriceChange cents={p.at.changeCents} />
                    </span>
                  </span>
                  <span className="tnum shrink-0 text-body text-ink-2">{money(p.at.point.cents)}</span>
                  <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
                </Link>
              ))}
            </Group>
          )}
          <Group title="Receipts" id="g-receipts">
            {recent.rows.map((r) => (
              <ReceiptListItem key={r.id} r={r} today={today} />
            ))}
            {recent.count > RECENT && (
              <Link href={`/receipts?store=${store.id}`} data-nav="forward" className="flex min-h-12 items-center px-4 text-body text-accent hover:bg-surface-2">
                See all {recent.count}
              </Link>
            )}
          </Group>
        </div>
      </PageBody>
    </>
  );
}
