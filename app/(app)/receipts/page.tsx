import { Camera, ReceiptText, X } from "lucide-react";
import Link from "next/link";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { ReceiptListItem } from "@/components/ReceiptListItem";
import { formatDate, formatMonth, money, plural } from "@/lib/format";
import { categoryOptions, householdPeople, listReceipts, type ReceiptFilters, type ReceiptRow } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { ReceiptFilterBar } from "./ReceiptFilterBar";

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
  };
  const page = Math.max(1, Number.parseInt(one(sp.page) || "1", 10) || 1);
  const [{ rows, hasMore, count, sumCents }, cats, people] = await Promise.all([
    listReceipts(user.id, filters, page),
    categoryOptions(),
    householdPeople(),
  ]);
  const filtered = Object.values(filters).some(Boolean);

  const groups = new Map<string, ReceiptRow[]>();
  for (const row of rows) {
    const k = row.purchaseDate ? row.purchaseDate.slice(0, 7) : "undated";
    groups.set(k, [...(groups.get(k) ?? []), row]);
  }

  const pageHref = (p: number, without?: keyof ReceiptFilters) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v && k !== without) q.set(k, v);
    if (p > 1) q.set("page", String(p));
    return `/receipts${q.size ? `?${q}` : ""}`;
  };

  // The filters in force, each a chip that removes itself.
  const STATUS_LABEL: Record<string, string> = { needs_review: "Needs review", processing: "Reading", filed: "Filed", failed: "Failed" };
  const chips: [keyof ReceiptFilters, string][] = [];
  if (filters.category) chips.push(["category", cats.find((c) => c.id === filters.category)?.name ?? "Category"]);
  if (filters.person) chips.push(["person", filters.person === user.id ? "Mine" : (people.find((p) => p.id === filters.person)?.name ?? "Person")]);
  if (filters.status) chips.push(["status", STATUS_LABEL[filters.status] ?? filters.status]);
  if (filters.from) chips.push(["from", `From ${formatDate(filters.from)}`]);
  if (filters.to) chips.push(["to", `To ${formatDate(filters.to)}`]);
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
        {sp.deleted && <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-ink-2">Receipt deleted.</p>}

        <div className="space-y-2.5">
          <ReceiptFilterBar
            filters={filters}
            categories={cats.map((c) => ({ id: c.id, name: c.name, depth: c.depth }))}
            people={people.map((p) => ({ id: p.id, name: p.id === user.id ? `${p.name} (me)` : p.name }))}
          />
          {chips.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Filters in use">
              {chips.map(([k, label]) => (
                <li key={k}>
                  <Link
                    href={pageHref(1, k)}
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
                  <Link href={filters.q ? `/receipts?q=${encodeURIComponent(filters.q)}` : "/receipts"} scroll={false} className="inline-flex min-h-9 items-center px-2 text-callout text-ink-2">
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
          [...groups.entries()].map(([month, list]) => (
            <section key={month}>
              <h2 className="mb-2 flex items-baseline justify-between px-1 text-sm font-semibold text-ink-2">
                <span>{month === "undated" ? "No date yet" : formatMonth(month)}</span>
                <span className="tnum font-normal">{money(list.reduce((s, r) => s + (r.totalCents ?? 0), 0))}</span>
              </h2>
              <ul className="card divide-y divide-line overflow-hidden">
                {list.map((r) => (
                  <li key={r.id}>
                    <ReceiptListItem r={r} />
                  </li>
                ))}
              </ul>
            </section>
          ))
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
      </PageBody>
    </>
  );
}
