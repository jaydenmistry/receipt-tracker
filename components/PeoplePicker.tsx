"use client";

import { Check } from "lucide-react";
import { Avatar } from "@/components/Badges";
import { type Choice, isPicked, tapChoice } from "@/lib/split/choices";
import type { Who } from "@/lib/split/shares";

export const personChip = (on: boolean) => `pressable flex min-h-11 items-center gap-2 rounded-full border py-1 pr-3.5 pl-1.5 text-callout ${on ? "border-accent bg-accent-soft text-ink" : "border-line bg-surface text-ink-2"}`;

/** Who it's for, the same wherever it's asked: a tap picks one, or adds one when splitting. */
export function PeoplePicker({ choices, picked, splitting, disabled, onPick, children, ...label }: { choices: Choice[]; picked: readonly Who[]; splitting: boolean; disabled?: boolean; onPick: (who: Who[]) => void; children?: React.ReactNode } & ({ "aria-label": string } | { "aria-labelledby": string })) {
  return (
    <div role="group" {...label} className="flex flex-wrap gap-2">
      {choices.map((c) => {
        const on = isPicked(picked, c, splitting);
        return (
          <button key={c.key} type="button" aria-pressed={on} disabled={disabled} className={personChip(on)} onClick={() => onPick(tapChoice(picked, c, splitting))}>
            <span className="flex -space-x-2.5" aria-hidden>
              {c.faces.slice(0, c.kind === "everyone" ? 3 : 2).map((f, i) =>
                // In place of the first face, so the chip stays the same width and nothing around it moves.
                on && i === 0 ? (
                  <span key={i} className="flex size-7 items-center justify-center rounded-full bg-accent text-accent-ink">
                    <Check size={16} strokeWidth={3} />
                  </span>
                ) : (
                  <span key={i} className={`flex rounded-full ${i > 0 ? "ring-2 ring-surface" : ""}`}>
                    <Avatar name={f.name} color={f.color} size={28} />
                  </span>
                ),
              )}
            </span>
            {c.label}
          </button>
        );
      })}
      {children}
    </div>
  );
}
