"use client";

import { Search, SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Sheet } from "@/components/Sheet";
import type { ReceiptFilters } from "@/lib/receipts/queries";

interface Option {
  id: string;
  name: string;
  depth?: 0 | 1;
}

const STATUSES: [string, string][] = [
  ["", "Any"],
  ["needs_review", "Needs review"],
  ["processing", "Reading"],
  ["filed", "Filed"],
  ["failed", "Failed"],
];

/**
 * Search stays on the page; everything else lives in one Filter sheet, so the
 * phone layout isn't three cramped dropdowns. Applying rewrites the URL (the
 * list is server-rendered from it), keeping the search text.
 */
export function ReceiptFilterBar({ filters, categories, people }: { filters: ReceiptFilters; categories: Option[]; people: Option[] }) {
  const router = useRouter();
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(filters);
  const active = (["category", "person", "status", "from", "to", "tax"] as const).filter((k) => filters[k]).length;

  const go = (next: ReceiptFilters) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v);
    router.replace(`/receipts${q.size ? `?${q}` : ""}`, { scroll: false });
  };
  const set = (k: keyof ReceiptFilters, v: string) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <>
      <form
        role="search"
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          go({ ...filters, q: search.current?.value.trim() ?? "" });
        }}
      >
        <label className="relative block flex-1">
          <span className="sr-only">Search</span>
          <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
          <input ref={search} name="q" defaultValue={filters.q} className="input pl-10" placeholder="Search stores, items, notes" type="search" enterKeyHint="search" />
        </label>
        <button
          type="button"
          className={`btn shrink-0 border ${active ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface text-ink"}`}
          aria-haspopup="dialog"
          onClick={() => {
            setDraft(filters);
            setOpen(true);
          }}
        >
          <SlidersHorizontal size={17} aria-hidden />
          Filter
          {active > 0 && (
            <span className="tnum -mr-1 min-w-5 rounded-full bg-accent px-1.5 text-caption leading-5 text-accent-ink">
              {active}
              <span className="sr-only"> active</span>
            </span>
          )}
        </button>
      </form>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Filter receipts"
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setDraft({ q: filters.q, category: "", person: "", status: "", from: "", to: "", tax: "" })}
            >
              Clear all
            </button>
            <button
              type="button"
              className="btn-primary flex-1"
              onClick={() => {
                setOpen(false);
                go({ ...draft, q: search.current?.value.trim() ?? filters.q });
              }}
            >
              Show receipts
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="f-category">
              Category
            </label>
            <select id="f-category" className="input" value={draft.category} onChange={(e) => set("category", e.target.value)}>
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.depth ? `\u2003${c.name}` : c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-person">
              Whose
            </label>
            <select id="f-person" className="input" value={draft.person} onChange={(e) => set("person", e.target.value)}>
              <option value="">Everyone</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <fieldset>
            <legend className="label">Status</legend>
            <div className="flex flex-wrap gap-2">
              {STATUSES.map(([v, label]) => (
                <label key={v || "any"}>
                  <input type="radio" name="f-status" className="peer sr-only" checked={draft.status === v} onChange={() => set("status", v)} />
                  <span className="pressable flex min-h-10 cursor-pointer items-center rounded-full border border-line px-3.5 text-callout text-ink-2 peer-checked:border-accent peer-checked:bg-accent-soft peer-checked:text-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
                    {label}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="f-from">
                From
              </label>
              <input id="f-from" type="date" className="input" value={draft.from} onChange={(e) => set("from", e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="f-to">
                To
              </label>
              <input id="f-to" type="date" className="input" value={draft.to} onChange={(e) => set("to", e.target.value)} />
            </div>
          </div>
          <label className="flex min-h-11 items-center gap-3 text-callout">
            <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={draft.tax === "any"} onChange={(e) => set("tax", e.target.checked ? "any" : "")} />
            Only tax-deductible
          </label>
        </div>
      </Sheet>
    </>
  );
}
