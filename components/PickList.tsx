"use client";

import { useRef, useState } from "react";
import { PhotoButton } from "@/components/PhotoButton";
import { PhotoViewer, type ViewerPage } from "@/components/PhotoViewer";
import { SearchInput } from "@/components/SearchInput";

export interface Choice {
  id: string;
  name: string;
  detail?: string;
  /** Searched too, but not shown. */
  also?: string;
  /** Can be looked at full screen before picking. */
  photos?: ViewerPage[];
}

/** Search a list and tap one: for picking the other store or item to combine with, or a purchase by its photo. */
export function PickList({ choices, label, disabled, onPick }: { choices: Choice[]; label: string; disabled?: boolean; onPick: (c: Choice) => void }) {
  const [q, setQ] = useState("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = choices.filter((c) => words.every((w) => `${c.name} ${c.also ?? ""}`.toLowerCase().includes(w))).slice(0, 50);
  const list = useRef<HTMLDivElement>(null);
  const photos = shown.flatMap((c) => (c.photos ?? []).map((p) => ({ ...p, label: [c.name, c.detail].filter(Boolean).join(" · ") })));
  const [viewer, setViewer] = useState({ at: 0, open: false });
  const viewed = photos[viewer.at];
  return (
    <div ref={list} className="space-y-3">
      <SearchInput value={q} onChange={setQ} label={label} />
      {shown.length === 0 ? (
        <p className="py-6 text-center text-callout text-ink-2">Nothing matches.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
          {shown.map((c) => {
            const first = c.photos?.[0];
            return (
              <li key={c.id} className="flex items-center">
                {first && <PhotoButton id={first.id} of={`the receipt from ${[c.name, c.detail].filter(Boolean).join(", ")}`} className="my-2 ml-3 h-16 w-12 rounded-lg" onOpen={() => setViewer({ at: photos.findIndex((p) => p.id === first.id), open: true })} />}
                <button type="button" disabled={disabled} onClick={() => onPick(c)} className={`flex min-h-12 min-w-0 flex-1 items-center gap-3 py-2 pr-4 text-left active:bg-line disabled:opacity-60 ${first ? "min-h-20 pl-3" : "pl-4"}`}>
                  <span className={`min-w-0 flex-1 ${first ? "" : "truncate"}`}>
                    <span className={`text-body ${first ? "block truncate" : ""}`}>{c.name}</span>
                    {first && c.detail && <span className="tnum block text-footnote text-ink-2">{c.detail}</span>}
                  </span>
                  {!first && c.detail && <span className="shrink-0 text-footnote text-ink-2">{c.detail}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {viewed && (
        <PhotoViewer
          pages={photos}
          index={viewer.at}
          onIndex={(at) => setViewer((v) => ({ ...v, at }))}
          open={viewer.open}
          onClose={() => setViewer((v) => ({ ...v, open: false }))}
          source={() => list.current?.querySelector<HTMLElement>(`[data-photo="${viewed.id}"]`) ?? null}
          downloadHref={`/api/files/${viewed.id}/original`}
        />
      )}
    </div>
  );
}
