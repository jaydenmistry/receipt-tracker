"use client";

import { Search } from "lucide-react";
import { useState } from "react";

export interface Choice {
  id: string;
  name: string;
  detail?: string;
  /** Searched too, but not shown. */
  also?: string;
}

/** Search a list and tap one: for picking the other store or item to combine with. */
export function PickList({ choices, label, disabled, onPick }: { choices: Choice[]; label: string; disabled?: boolean; onPick: (c: Choice) => void }) {
  const [q, setQ] = useState("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = choices.filter((c) => words.every((w) => `${c.name} ${c.also ?? ""}`.toLowerCase().includes(w))).slice(0, 50);
  return (
    <div className="space-y-3">
      <label className="relative block">
        <span className="sr-only">{label}</span>
        <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
        <input type="search" className="input pl-10" placeholder={label} value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {shown.length === 0 ? (
        <p className="py-6 text-center text-callout text-ink-2">Nothing matches.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
          {shown.map((c) => (
            <li key={c.id}>
              <button type="button" disabled={disabled} onClick={() => onPick(c)} className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left active:bg-line disabled:opacity-60">
                <span className="min-w-0 flex-1 truncate text-body">{c.name}</span>
                {c.detail && <span className="shrink-0 text-footnote text-ink-2">{c.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
