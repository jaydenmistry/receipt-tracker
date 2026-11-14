"use client";

import { Loader2 } from "lucide-react";
import { useId, useOptimistic, useTransition } from "react";

/**
 * An on/off row: label, optional description, and a switch. The switch flips
 * at once and calls `onChange`; if that reports failure it flips back.
 */
export function SwitchRow({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => Promise<boolean>;
}) {
  const id = useId();
  const [pending, start] = useTransition();
  const [shown, setShown] = useOptimistic(checked);
  return (
    <div className="flex items-center gap-4 py-3">
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block text-callout">
          {label}
        </label>
        {description && <p className="text-footnote text-ink-2">{description}</p>}
      </div>
      {pending && <Loader2 size={14} className="animate-spin text-ink-3" />}
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={shown}
        disabled={disabled}
        onClick={() =>
          start(async () => {
            setShown(!shown);
            await onChange(!shown);
          })
        }
        className={`hit inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 ${shown ? "bg-accent" : "bg-ink-3"}`}
      >
        <span className={`inline-block size-6 rounded-full bg-white shadow transition-transform ${shown ? "translate-x-[22px]" : "translate-x-0.5"}`} />
      </button>
    </div>
  );
}
