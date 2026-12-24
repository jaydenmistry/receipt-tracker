"use client";

import { useId, useOptimistic, useTransition } from "react";
import { buzz } from "@/lib/client/haptics";

/** An on/off switch: a checkbox with the switch role, 51×31 like iOS. A small target, so it only comes in a row that flips it too. */
function Switch({ checked, onChange, disabled, labelledBy, describedBy }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; labelledBy: string; describedBy?: string }) {
  return (
    <span className="relative inline-flex h-[31px] w-[51px] shrink-0">
      <input
        type="checkbox"
        role="switch"
        // Safari's own switch, for the small tap an iPhone gives when it's flipped. The look stays ours.
        {...{ switch: "" }}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        checked={checked}
        disabled={disabled}
        onChange={(e) => {
          buzz("tick");
          onChange(e.target.checked);
        }}
        className="peer absolute inset-0 z-10 cursor-pointer appearance-none rounded-full disabled:cursor-not-allowed"
      />
      <span aria-hidden className="absolute inset-0 rounded-full bg-ink-3/45 transition-colors duration-200 peer-checked:bg-accent peer-disabled:opacity-50" />
      <span aria-hidden className="absolute top-[2px] left-[2px] size-[27px] rounded-full bg-white shadow-[0_2px_6px_rgb(0_0_0/0.18)] transition-transform duration-200 ease-(--ease-out-quick) peer-checked:translate-x-5" />
    </span>
  );
}

/** A row with a switch. The whole row flips it, so there's no small spot to hit. */
export function SwitchField({ label, detail, checked, onChange, disabled, className = "" }: { label: React.ReactNode; detail?: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; className?: string }) {
  const id = useId();
  return (
    <label className={`flex min-h-12 items-center justify-between gap-3 px-4 py-2 select-none ${disabled ? "" : "cursor-pointer active:bg-ink/5"} ${className}`}>
      <span className="min-w-0">
        <span id={`${id}-label`} className="block text-body">
          {label}
        </span>
        {detail && (
          <span id={`${id}-detail`} className="block text-footnote text-ink-2">
            {detail}
          </span>
        )}
      </span>
      <Switch checked={checked} onChange={onChange} disabled={disabled} labelledBy={`${id}-label`} describedBy={detail ? `${id}-detail` : undefined} />
    </label>
  );
}

/** The same, saved as soon as it's flipped: it moves at once, and moves back if `onChange` reports that saving failed. */
export function SwitchRow({ label, description, checked, disabled, onChange }: { label: string; description?: string; checked: boolean; disabled?: boolean; onChange: (next: boolean) => Promise<boolean> }) {
  const [, start] = useTransition();
  const [shown, setShown] = useOptimistic(checked);
  return (
    <SwitchField
      label={label}
      detail={description}
      checked={shown}
      disabled={disabled}
      onChange={(next) =>
        start(async () => {
          setShown(next);
          await onChange(next);
        })
      }
    />
  );
}
