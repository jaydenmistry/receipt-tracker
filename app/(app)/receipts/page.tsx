import { Camera, ChevronRight, ClipboardCheck, ReceiptText, Trash2, X } from "lucide-react";
import Link from "next/link";
import { DeskSource } from "@/components/desk/Desk";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { rangeOf } from "@/lib/date-ranges";
import { env } from "@/lib/env";
import { formatDate, formatMonth, money, plural } from "@/lib/format";
import { todayIso } from "@/lib/receipts/extract";
import { categoryOptions, deletedCount, listReceipts, reviewCount, type ReceiptFilters, type ReceiptRow } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { spenders } from "@/lib/split";
import { getStore } from "@/lib/stores";
import { ReceiptFilterBar } from "./ReceiptFilterBar";
import { ReceiptList } from "./ReceiptList";

export const metadata = { title: "Receipts" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const filters: ReceiptFilters = {
    q: one(sp.q),
    category: one(sp.category),
    person: one(sp.person),
    status: one(sp.status),
    from: one(sp.from),
    to: one(sp.to),
    tax: one(sp.tax),
    store: one(sp.store),
  };
  const page = Math.max(1, Number.parseInt(one(sp.page) || "1", 10) || 1);
  const [{ rows, hasMore, count, sumCents }, cats, people, toCheck, deleted] = await Promise.all([
    listReceipts(user.id, filters, page),
    categoryOptions(),
    spenders(),
    user.role === "viewer" ? 0 : reviewCount(user.id),
    user.role === "viewer" ? 0 : deletedCount(user.id),
  ]);
  const store = filters.store ? await getStore(user.id, filters.store) : null;
  const filtered = Object.values(filters).some(Boolean);
  const today = todayIso(env.timezone);

  const groups = new Map<string, ReceiptRow[]>();
  for (const row of rows) {
    const k = row.purchaseDate ? row.purchaseDate.slice(0, 7) : "undated";
    groups.set(k, [...(groups.get(k) ?? []), row]);
  }

  const pageHref = (p: number, ...without: (keyof ReceiptFilters)[]) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v && !without.includes(k as keyof ReceiptFilters)) q.set(k, v);
    if (p > 1) q.set("page", String(p));
    return `/receipts${q.size ? `?${q}` : ""}`;
  };

  // The filters in force, each a chip that removes itself.
  const STATUS_LABEL: Record<string, string> = { needs_review: "To check", processing: "Reading", filed: "Filed", failed: "Couldn’t be read" };
  const chips: [keyof ReceiptFilters, string][] = [];
  const range = rangeOf(filters.from, filters.to, today);
  if (range) chips.push(["from", range.label]);
  if (filters.category) chips.push(["category", filters.category === "none" ? "Uncategorized" : (cats.find((c) => c.id === filters.category)?.name ?? "Category")]);
  if (filters.person) chips.push(["person", filters.person === user.id ? "Mine" : (people.find((p) => p.id === filters.person)?.name ?? "Person")]);
  if (filters.status) chips.push(["status", STATUS_LABEL[filters.status] ?? filters.status]);
  if (filters.from && !range) chips.push(["from", `From ${formatDate(filters.from)}`]);
  if (filters.to && !range) chips.push(["to", `To ${formatDate(filters.to)}`]);
  if (filters.store) chips.push(["store", store?.name ?? "Store"]);
  if (filters.tax) chips.push(["tax", "Tax-deductible"]);

  return (
    <>
      <PageHeader
        title="Receipts"
        subtitle={count ? `${plural(count, "receipt")} · ${money(sumCents)}` : undefined}
        actions={
          user.role !== "viewer" && (
            <Link href="/scan" className="btn-primary hidden sm:inline-flex">
              <Camera size={18} /> Add
            </Link>
          )
        }
      />
      <PageBody className="space-y-4">
        <div className="space-y-2.5">
          <ReceiptFilterBar
            filters={filters}
            categories={cats.map((c) => ({ id: c.id, name: c.name, depth: c.depth }))}
            people={people.map((p) => ({ id: p.id, name: p.id === user.id ? "Me" : p.name }))}
            today={today}
          />
          {chips.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Filters in use">
              {chips.map(([k, label]) => (
                <li key={k}>
                  <Link
                    href={range && k === "from" ? pageHref(1, "from", "to") : pageHref(1, k)}
                    scroll={false}
                    className="pressable inline-flex min-h-9 items-center gap-1.5 rounded-full bg-accent-soft pr-2.5 pl-3.5 text-callout font-medium text-accent"
                    aria-label={`Remove filter: ${label}`}
                  >
                    {label}
                    <X size={15} aria-hidden />
                  </Link>
                </li>
              ))}
              {chips.length > 1 && (
                <li>
                  <Link href={filters.q ? `/receipts?q=${encodeURIComponent(filters.q)}` : "/receipts"} scroll={false} className="hit inline-flex min-h-9 items-center px-2 text-callout text-ink-2">
                    Clear all
                  </Link>
                </li>
              )}
            </ul>
          )}
        </div>

        {rows.length === 0 ? (
          <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
            <ReceiptText size={32} className="text-ink-3" />
            <p className="text-ink-2">{filtered ? "No receipts match these filters." : "No receipts yet."}</p>
            {!filtered && user.role !== "viewer" && (
              <Link href="/scan" className="btn-primary">
                <Camera size={18} /> Add your first receipt
              </Link>
            )}
          </div>
        ) : (
          <div>
            {toCheck > 0 && !filtered && page === 1 && (
              <Link
                href="/review"
                data-nav="forward"
                className="card mb-1 flex items-center gap-3 px-3 py-2.5 transition-[scale,background-color] duration-150 ease-(--ease-out-quick) hover:bg-surface-2 active:scale-[0.98] sm:px-4"
              >
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-warn-soft text-warn">
                  <ClipboardCheck size={20} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-callout font-medium">{plural(toCheck, "receipt")} to check</span>
                  <span className="block text-footnote text-ink-2">We weren&apos;t sure about something</span>
                </span>
                <ChevronRight size={20} className="text-ink-3" aria-hidden />
              </Link>
            )}
            <DeskSource rows={rows} href={pageHref(page)} more={hasMore} q={filters.q ?? ""} />
            <ReceiptList
              today={today}
              me={user.id}
              canEdit={user.role !== "viewer"}
              showOwner={!filters.person}
              groups={[...groups.entries()].map(([month, list]) => ({
                key: month,
                label: month === "undated" ? "No date yet" : formatMonth(month),
                total: money(list.reduce((s, r) => s + (r.totalCents ?? 0), 0)),
                rows: list,
              }))}
            />
          </div>
        )}

        {(page > 1 || hasMore) && (
          <nav className="flex justify-between">
            {page > 1 ? (
              <Link className="btn-secondary" href={pageHref(page - 1)}>
                Newer
              </Link>
            ) : (
              <span />
            )}
            {hasMore && (
              <Link className="btn-secondary" href={pageHref(page + 1)}>
                Older
              </Link>
            )}
          </nav>
        )}
        {deleted > 0 && !filtered && (
          <p className="text-center">
            <Link href="/receipts/deleted" data-nav="forward" className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-callout text-ink-2">
              <Trash2 size={16} aria-hidden /> Recently deleted <span className="tnum">({deleted})</span>
            </Link>
          </p>
        )}
      </PageBody>
    </>
  );
}
