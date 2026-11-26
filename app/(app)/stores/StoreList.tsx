"use client";

import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { money, plural } from "@/lib/format";

export interface StoreItem {
  id: string;
  name: string;
  visits: number;
  yearCents: number;
  /** "Dec 19", with the year when it isn't this one. */
  last: string;
  icon: string | null;
  color: string | null;
}

/** Every store, filtered as you type. */
export function StoreList({ stores }: { stores: StoreItem[] }) {
  const [q, setQ] = useState("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = stores.filter((s) => words.every((w) => s.name.toLowerCase().includes(w)));
  return (
    <>
      <label className="relative block">
        <span className="sr-only">Search stores</span>
        <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
        <input type="search" className="input pl-10" placeholder="Search stores" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {shown.length === 0 ? (
        <p className="card px-4 py-10 text-center text-ink-2">No stores match &ldquo;{q.trim()}&rdquo;.</p>
      ) : (
        <ul className="card divide-y divide-line overflow-hidden">
          {shown.map((s) => (
            <li key={s.id}>
              <Link href={`/stores/${s.id}`} data-nav="forward" className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-surface-2 active:bg-surface-2">
                <CategoryIcon icon={s.icon} color={s.color} />
                {/* With large text the amount drops under the name instead of squeezing it out. */}
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
                  <span className="min-w-0 flex-[1_1_7rem]">
                    <span className="block truncate text-body">{s.name}</span>
                    <span className="block truncate text-footnote text-ink-2">
                      {plural(s.visits, "visit")} · last {s.last}
                    </span>
                  </span>
                  <span className="tnum shrink-0 text-body text-ink-2">{money(s.yearCents)}</span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
