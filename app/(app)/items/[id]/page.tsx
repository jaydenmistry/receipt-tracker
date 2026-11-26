import { ChevronRight, Tag } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PriceHistory } from "@/components/charts/PriceHistory";
import { Group } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { env } from "@/lib/env";
import { formatDate, money, plural } from "@/lib/format";
import { lowestLately, MAX_SERIES, type PricePoint } from "@/lib/products/prices";
import { addMonths } from "@/lib/receipts/derive";
import { todayIso } from "@/lib/receipts/extract";
import { requireUser } from "@/lib/session";
import { getProduct, productChoices, productWordings } from "@/lib/stores";
import { ItemControls } from "./ItemControls";

export const metadata = { title: "Item" };

/** Purchases shown before "Show N earlier". */
const RECENT = 10;

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const product = await getProduct(user.id, id);
  if (!product || product.points.length === 0) notFound();
  const { points, size } = product;
  const editable = user.role !== "viewer";
  const [choices, wordings] = editable ? await Promise.all([productChoices(user.id), productWordings(user.id, product.id)]) : [[], []];

  const stores = new Map<string, { id: string; name: string; points: PricePoint[] }>();
  for (const p of points) {
    const key = p.merchantId ?? "none";
    const s = stores.get(key) ?? { id: key, name: "", points: [] };
    s.name = p.merchantName ?? "Unknown store";
    s.points.push(p);
    stores.set(key, s);
  }
  const ranked = [...stores.values()].sort((a, b) => b.points.length - a.points.length);
  const charted = ranked.slice(0, MAX_SERIES);
  const lowest = size ? lowestLately(points, addMonths(todayIso(env.timezone), -3)) : null;

  const note =
    ranked.length < 2
      ? null
      : !size
        ? "No receipt shows the size, so these may not be the same amount."
        : ranked.length > MAX_SERIES
          ? `The ${MAX_SERIES} stores you buy it at most. The list has them all.`
          : null;

  const purchase = (p: PricePoint) => (
    <Link key={p.receiptId} href={`/receipts/${p.receiptId}`} data-nav="forward" className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-surface-2 active:bg-surface-2">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body">{p.merchantName ?? "Unknown store"}</span>
        <span className="block truncate text-footnote text-ink-2">
          {formatDate(p.date)}
          {p.quantity !== 1 && ` · ${Number(p.quantity.toFixed(2))} for ${money(p.paidCents)}`}
        </span>
      </span>
      <span className="tnum shrink-0 text-body text-ink-2">{money(p.cents)}</span>
      <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
    </Link>
  );
  const newest = [...points].reverse();

  return (
    <>
      <PageHeader
        title={product.name}
        subtitle={`${size ? `${size} · ` : ""}bought ${points.length === 1 ? "once" : plural(points.length, "time")}`}
        back={ranked[0]!.id === "none" ? { href: "/stores", label: "Stores" } : { href: `/stores/${ranked[0]!.id}`, label: ranked[0]!.name }}
        actions={
          editable && (
            <ItemControls
              id={product.id}
              name={product.name}
              wordings={wordings}
              others={choices
                .filter((c) => c.id !== product.id && (!c.size || !size || c.size === size))
                .map((c) => ({ id: c.id, name: c.size ? `${c.name}, ${c.size}` : c.name, detail: c.stores[0] }))}
            />
          )
        }
      />
      <PageBody narrow className="space-y-6">
        {points.length > 1 && <PriceHistory series={charted.map((s) => ({ id: s.id, name: s.name, points: s.points.map((p) => ({ key: p.receiptId, date: p.date, cents: p.cents })) }))} note={note} />}
        {lowest && (
          <p className="flex items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-callout">
            <Tag size={18} className="shrink-0 text-accent" aria-hidden />
            <span>
              Lowest in the last 3 months: <span className="font-semibold">{lowest.merchantName}</span>, {money(lowest.cents)} on {formatDate(lowest.date)}
            </span>
          </p>
        )}
        <Group title="Purchases" id="g-purchases" note="What was paid for one. Coupons printed on their own line aren't taken off.">
          {newest.slice(0, RECENT).map(purchase)}
          {newest.length > RECENT && (
            <details className="group">
              <summary className="flex min-h-12 cursor-pointer list-none items-center px-4 text-body text-accent hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
                <span className="group-open:hidden">Show {newest.length - RECENT} earlier</span>
                <span className="hidden group-open:inline">Show fewer</span>
              </summary>
              <div className="divide-y divide-line border-t border-line">{newest.slice(RECENT).map(purchase)}</div>
            </details>
          )}
        </Group>
      </PageBody>
    </>
  );
}
