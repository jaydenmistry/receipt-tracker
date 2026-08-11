import { Camera, ReceiptText, Search } from "lucide-react";
import Link from "next/link";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { ReceiptListItem } from "@/components/ReceiptListItem";
import { formatMonth, money, plural } from "@/lib/format";
import { categoryOptions, householdPeople, listReceipts, type ReceiptFilters, type ReceiptRow } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { AutoSubmit } from "./AutoSubmit";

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

  const pageHref = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v) q.set(k, v);
    if (p > 1) q.set("page", String(p));
    return `/receipts${q.size ? `?${q}` : ""}`;
  };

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
      <PageBody className="space-y-4 pb-28">
        {sp.deleted && <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-ink-2">Receipt deleted.</p>}

        <AutoSubmit className="card grid grid-cols-3 gap-2 p-3 sm:grid-cols-[1fr_auto_auto_auto]">
          <label className="relative col-span-3 block sm:col-span-1">
            <span className="sr-only">Search</span>
            <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3" />
            <input name="q" defaultValue={filters.q} className="input pl-10" placeholder="Search stores, items, notes" type="search" />
          </label>
          <select name="category" defaultValue={filters.category} className="input min-h-10 px-2.5 sm:min-h-11 sm:w-44 sm:px-3.5" aria-label="Category" data-autosubmit>
            <option value="">Category</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.depth ? `   ${c.name}` : c.name}
              </option>
            ))}
          </select>
          <select name="person" defaultValue={filters.person} className="input min-h-10 px-2.5 sm:min-h-11 sm:w-36 sm:px-3.5" aria-label="Person" data-autosubmit>
            <option value="">Everyone</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id === user.id ? "Me" : p.name}
              </option>
            ))}
          </select>
          <select name="status" defaultValue={filters.status} className="input min-h-10 px-2.5 sm:min-h-11 sm:w-36 sm:px-3.5" aria-label="Status" data-autosubmit>
            <option value="">Status</option>
            <option value="needs_review">Needs review</option>
            <option value="processing">Reading</option>
            <option value="filed">Filed</option>
            <option value="failed">Failed</option>
          </select>
          <details className="col-span-3 sm:col-span-4" open={Boolean(filters.from || filters.to || filters.tax)}>
            <summary className="cursor-pointer px-1 py-1 text-sm text-ink-2 select-none">More filters</summary>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <label>
                <span className="label">From</span>
                <input type="date" name="from" defaultValue={filters.from} className="input" data-autosubmit />
              </label>
              <label>
                <span className="label">To</span>
                <input type="date" name="to" defaultValue={filters.to} className="input" data-autosubmit />
              </label>
              <label className="col-span-2 flex items-end gap-2 pb-2.5 text-sm">
                <input type="checkbox" name="tax" value="any" defaultChecked={filters.tax === "any"} className="size-5 accent-[var(--accent)]" data-autosubmit />
                Only tax-deductible
              </label>
            </div>
          </details>
          {filtered && (
            <Link href="/receipts" className="col-span-3 text-sm font-medium text-accent sm:col-span-4">
              Clear filters
            </Link>
          )}
        </AutoSubmit>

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
