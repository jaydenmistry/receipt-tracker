"use client";

import { useState, useTransition } from "react";
import { NameSheet } from "@/components/NameSheet";
import type { Choice } from "@/components/PickList";
import { combineItems, saveItemName, separateItem } from "../../stores/actions";

export interface Wording {
  merchantId: string;
  store: string;
  key: string;
}

export function ItemControls({ id, name, others, wordings }: { id: string; name: string; others: Choice[]; wordings: Wording[] }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <NameSheet
      kind="item"
      name={name}
      others={others}
      combineNote="Their prices share one history. You can separate them again here."
      onRename={(v) => saveItemName(id, v)}
      onCombine={(into) => combineItems(id, into)}
    >
      {wordings.length > 1 && (
        <section aria-labelledby="wordings">
          <h3 id="wordings" className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">
            On receipts as
          </h3>
          <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
            {wordings.map((w) => (
              <li key={`${w.merchantId}-${w.key}`} className="flex min-h-14 items-center gap-3 py-1 pr-2 pl-4">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body uppercase">{w.key}</span>
                  <span className="block truncate text-footnote text-ink-2">{w.store}</span>
                </span>
                <button
                  type="button"
                  disabled={pending}
                  aria-label={`Separate ${w.key} at ${w.store}`}
                  className="pressable min-h-11 rounded-lg px-2 text-callout text-accent disabled:text-ink-3"
                  onClick={() =>
                    start(async () => {
                      const r = await separateItem(id, w.merchantId, w.key);
                      setError(r.ok ? null : r.error);
                    })
                  }
                >
                  Separate
                </button>
              </li>
            ))}
          </ul>
          <p className="px-4 pt-1.5 text-footnote text-ink-2">Separate one if it&apos;s a different thing.</p>
          {error && (
            <p role="alert" className="mt-2 px-4 text-footnote text-bad">
              {error}
            </p>
          )}
        </section>
      )}
    </NameSheet>
  );
}
