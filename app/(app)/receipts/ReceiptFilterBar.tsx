"use client";

import { SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { SearchInput } from "@/components/SearchInput";
import { Sheet } from "@/components/Sheet";
import { searchField, takeSearch } from "@/lib/client/search-key";
import { quickRanges, rangeOf } from "@/lib/date-ranges";
import type { ReceiptFilters } from "@/lib/receipts/queries";

interface Option {
  id: string;
  name: string;
  depth?: 0 | 1;
}

const STATUSES: [string, string][] = [
  ["", "Any"],
  ["needs_review", "To check"],
  ["processing", "Reading"],
  ["filed", "Filed"],
  ["failed", "Couldn’t be read"],
];

const chip =
  "pressable flex min-h-10 cursor-pointer items-center rounded-full border border-line px-3.5 text-callout text-ink-2 peer-checked:border-accent peer-checked:bg-accent-soft peer-checked:text-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent";

/**
 * Search stays on the page; everything else lives in one Filter sheet, so the
 * phone layout isn't three cramped dropdowns. Applying rewrites the URL (the
 * list is server-rendered from it), keeping the search text.
 */
export function ReceiptFilterBar({ filters, categories, people, today }: { filters: ReceiptFilters; categories: Option[]; people: Option[]; today: string }) {
  const router = useRouter();
  const [q, setQ] = useState(filters.q ?? "");
  const [typing, setTyping] = useState(false);
  const [searched, setSearched] = useState(filters.q);
  if (searched !== filters.q) {
    setSearched(filters.q);
    // The field says what the list shows, unless someone is in it: these can be the results for what they had a few letters ago.
    if (!typing) setQ(filters.q ?? "");
  }
  const [searching, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // They pressed "/" on another page.
  useEffect(() => void (takeSearch() && searchField()?.focus()), []);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(filters);
  const active = (["category", "person", "status", "tax"] as const).filter((k) => filters[k]).length + (filters.from || filters.to ? 1 : 0);
  // Dates of their own: the two fields only show when asked for.
  const [custom, setCustom] = useState(false);
  const range = rangeOf(draft.from, draft.to, today);
  const own = custom || (!range && Boolean(draft.from || draft.to));

  const go = (next: ReceiptFilters) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v) params.set(k, v);
    start(() => router.replace(`/receipts${params.size ? `?${params}` : ""}`, { scroll: false }));
  };
  /** Looks for it once the typing pauses, or right away. */
  const search = (text: string, wait = 0) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // Tapped a receipt in the meantime (AppShell notes where to): don't pull them back.
      const to = document.documentElement.dataset.navTo;
      if (location.pathname === "/receipts" && (!to || to === "/receipts")) go({ ...filters, q: text.trim() });
    }, wait);
  };
  const set = (k: keyof ReceiptFilters, v: string) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <>
      <form
        role="search"
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          search(q);
          // Done typing: the keyboard makes room for the results.
          (document.activeElement as HTMLElement | null)?.blur();
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" || !(e.target as Element).matches("[type=search]")) return;
          e.preventDefault();
          document.querySelector<HTMLElement>("#main a[data-row]")?.focus();
        }}
        onFocus={(e) => setTyping(e.target.matches("[type=search]"))}
        onBlur={() => setTyping(false)}
      >
        <SearchInput
          className="min-w-0 flex-1"
          value={q}
          onChange={(text) => {
            setQ(text);
            search(text, text ? 220 : 0);
          }}
          busy={searching}
          label="Search receipts"
          placeholder="Search stores, items, notes"
          shortcut
        />
        <button
          type="button"
          className={`btn shrink-0 border ${active ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface text-ink"}`}
          aria-haspopup="dialog"
          onClick={() => {
            setDraft(filters);
            setCustom(false);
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
              onClick={() => {
                setDraft({ q: filters.q, category: "", person: "", status: "", from: "", to: "", tax: "" });
                setCustom(false);
              }}
            >
              Clear all
            </button>
            <button
              type="button"
              className="btn-primary flex-1"
              onClick={() => {
                setOpen(false);
                go({ ...draft, q: q.trim() });
              }}
            >
              Show receipts
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <fieldset>
            <legend className="label">When</legend>
            <div className="flex flex-wrap gap-2">
              {[{ label: "Any time", from: "", to: "" }, ...quickRanges(today)].map((x) => (
                <label key={x.label}>
                  <input
                    type="radio"
                    name="f-when"
                    className="peer sr-only"
                    checked={!own && (draft.from ?? "") === x.from && (draft.to ?? "") === x.to}
                    onChange={() => {
                      setCustom(false);
                      setDraft((d) => ({ ...d, from: x.from, to: x.to }));
                    }}
                  />
                  <span className={chip}>{x.label}</span>
                </label>
              ))}
              <label>
                <input type="radio" name="f-when" className="peer sr-only" checked={own} onChange={() => setCustom(true)} />
                <span className={chip}>Pick dates</span>
              </label>
            </div>
            {own && (
              <div className="mt-3 grid grid-cols-2 gap-3">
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
            )}
          </fieldset>
          <div>
            <label className="label" htmlFor="f-category">
              Category
            </label>
            <select id="f-category" className="input" value={draft.category} onChange={(e) => set("category", e.target.value)}>
              <option value="">All categories</option>
              <option value="none">Uncategorized</option>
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
                  <span className={chip}>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex min-h-11 items-center gap-3 text-callout">
            <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={draft.tax === "any"} onChange={(e) => set("tax", e.target.checked ? "any" : "")} />
            Only tax-deductible
          </label>
        </div>
      </Sheet>
    </>
  );
}
