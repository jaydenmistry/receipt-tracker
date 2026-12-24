import { eq } from "drizzle-orm";
import { RotateCcw, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { formatDate, plural, relativeDays } from "@/lib/format";
import { visibleTo } from "@/lib/receipts/access";
import { todayIso } from "@/lib/receipts/extract";
import { wentBack } from "@/lib/returns";
import { requireUser } from "@/lib/session";
import { WarrantyToggle } from "./WarrantyControls";

export const metadata = { title: "Warranties & returns" };

type Row = {
  id: string;
  receiptId: string;
  itemName: string;
  purchaseDate: string | null;
  returnBy: string | null;
  warrantyUntil: string | null;
  status: string;
  returnClosedAt: Date | null;
  /** It's back at the store. */
  wentBack: boolean;
  merchant: string | null;
};

function DaysChip({ days }: { days: number }) {
  const tone = days <= 7 ? "bg-warn-soft text-warn" : "bg-surface-2 text-ink-2";
  return <span className={`chip ${tone}`}>{days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days} days left`}</span>;
}

export default async function WarrantiesPage() {
  const user = await requireUser();
  const today = todayIso();
  const w = schema.warranties;
  const rows: Row[] = await db
    .select({
      id: w.id,
      receiptId: w.receiptId,
      itemName: w.itemName,
      purchaseDate: w.purchaseDate,
      returnBy: w.returnBy,
      warrantyUntil: w.warrantyUntil,
      status: w.status,
      returnClosedAt: w.returnClosedAt,
      wentBack,
      merchant: schema.receipts.merchantName,
    })
    .from(w)
    .innerJoin(schema.receipts, eq(schema.receipts.id, w.receiptId))
    .where(visibleTo(user.id));

  const active = rows.filter((r) => r.status === "active" && !r.wentBack);
  const returnOpen = (r: Row) => !!r.returnBy && r.returnBy >= today && !r.returnClosedAt;
  const warrantyOpen = (r: Row) => !!r.warrantyUntil && r.warrantyUntil >= today;
  const returns = active.filter(returnOpen).sort((a, b) => a.returnBy!.localeCompare(b.returnBy!));
  const covered = active.filter(warrantyOpen).sort((a, b) => a.warrantyUntil!.localeCompare(b.warrantyUntil!));
  const past = rows.filter((r) => r.status !== "active" || r.wentBack || r.returnClosedAt || (!returnOpen(r) && !warrantyOpen(r)));
  const editable = user.role !== "viewer";

  const item = (r: Row, date: string, kind: "return" | "warranty") => (
    // A container query in rem: when large text makes the row cramped, the chip and Done move under the name.
    <li key={`${kind}-${r.id}`} className="@container flex flex-wrap items-start gap-x-3 gap-y-2 py-3">
      <span className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl ${kind === "return" ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent"}`}>
        {kind === "return" ? <RotateCcw size={17} /> : <ShieldCheck size={17} />}
      </span>
      <Link href={`/receipts/${r.receiptId}`} className="min-w-0 flex-1">
        <span className="line-clamp-2 text-callout font-medium">{r.itemName}</span>
        <span className="block text-footnote text-ink-2">
          {r.merchant ?? "Unknown store"}
          <span className="hidden sm:inline"> · bought {formatDate(r.purchaseDate)}</span> · {kind === "return" ? "return by" : "covered until"} {formatDate(date)}
        </span>
      </Link>
      <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2 @max-[18rem]:basis-full @max-[18rem]:flex-row @max-[18rem]:items-center @max-[18rem]:justify-between @max-[18rem]:pl-12">
        <DaysChip days={relativeDays(today, date)} />
        {editable && <WarrantyToggle id={r.id} closed={false} part={kind === "return" ? "return" : "all"} />}
      </div>
    </li>
  );

  return (
    <>
      <PageHeader title="Warranties & returns" subtitle="With a reminder before each one runs out." back={{ href: "/more", label: "More" }} />
      <PageBody className="space-y-4">
        <section className="card px-4 pt-3 pb-1">
          <h2 className="font-semibold">Return windows {returns.length > 0 && <span className="font-normal text-ink-3">· {returns.length}</span>}</h2>
          {returns.length === 0 ? (
            <p className="py-3 text-callout text-ink-3">No open return windows. Open a receipt and choose &ldquo;Track a return or warranty&rdquo; to add one.</p>
          ) : (
            <ul className="divide-y divide-line">{returns.map((r) => item(r, r.returnBy!, "return"))}</ul>
          )}
        </section>

        <section className="card px-4 pt-3 pb-1">
          <h2 className="font-semibold">Under warranty {covered.length > 0 && <span className="font-normal text-ink-3">· {covered.length}</span>}</h2>
          {covered.length === 0 ? (
            <p className="py-3 text-callout text-ink-3">Electronics, appliances and tools get a warranty date automatically when Claude reads the receipt.</p>
          ) : (
            <ul className="divide-y divide-line">{covered.map((r) => item(r, r.warrantyUntil!, "warranty"))}</ul>
          )}
        </section>

        {past.length > 0 && (
          <details className="card px-4 py-3">
            <summary className="cursor-pointer font-semibold">Past and done · {plural(past.length, "item")}</summary>
            <ul className="mt-2 divide-y divide-line">
              {past.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2 text-callout text-ink-2">
                  <Link href={`/receipts/${r.receiptId}`} className="min-w-0 flex-1 truncate">
                    {r.itemName} · {r.merchant ?? "Unknown store"}
                    {r.wentBack ? " · returned" : r.status === "active" && r.returnClosedAt ? " · return settled" : ""}
                  </Link>
                  {!r.wentBack && (r.status !== "active" || r.returnClosedAt) && editable && <WarrantyToggle id={r.id} closed />}
                </li>
              ))}
            </ul>
          </details>
        )}
      </PageBody>
    </>
  );
}
