"use client";

import { useState } from "react";
import { setTextCookie, showTextScale } from "@/lib/client/text-size";
import { CHOSEN, TEXT_SIZES } from "@/lib/text-size";

/** Changes the whole app's size as it's picked. */
export function TextSizePicker({ value: initial }: { value: number }) {
  const [value, setValue] = useState(initial);
  return (
    <fieldset>
      <legend className="sr-only">Text size</legend>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1">
        {TEXT_SIZES.map((o) => (
          <label key={o.value}>
            <input
              type="radio"
              name="text-size"
              checked={value === o.value}
              onChange={() => {
                setValue(o.value);
                setTextCookie(CHOSEN, o.value);
                showTextScale();
              }}
              className="peer sr-only"
            />
            <span className="flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-lg px-1 text-center text-ink-2 transition-colors peer-checked:bg-surface peer-checked:font-medium peer-checked:text-ink peer-checked:shadow-[var(--shadow-card)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
              {/* In px, so the three keep their difference whatever is picked. */}
              <span aria-hidden className="leading-none font-semibold" style={{ fontSize: Math.round(15 * o.value ** 1.6) }}>
                Aa
              </span>
              <span className="mt-1 text-footnote">{o.label}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
