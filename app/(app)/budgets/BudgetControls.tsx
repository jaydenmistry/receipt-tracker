"use client";

import { EyeOff, Loader2, Pencil, Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { centsToInput } from "@/lib/format";
import { saveBudget, setSeriesDismissed } from "./actions";

/** Inline "edit amount" for one budget (or "Set budget" when there is none). */
export function BudgetAmount({ categoryId, cents, label, compact = false }: { categoryId: string | null; cents: number | null; label: string; compact?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(cents ? centsToInput(cents).replace(/\.00$/, "") : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!editing) {
    const aria = cents ? `Edit ${label} budget` : `Set ${label} budget`;
    if (compact) {
      return (
        <button type="button" className="btn-ghost size-9 min-h-9 shrink-0 p-0 text-ink-3 hover:text-accent" onClick={() => setEditing(true)} aria-label={aria} title={aria}>
          <Pencil size={15} />
        </button>
      );
    }
    return (
      <button type="button" className="btn-ghost min-h-8 shrink-0 px-2 text-sm text-accent" onClick={() => setEditing(true)} aria-label={aria}>
        {cents ? <Pencil size={14} /> : <Plus size={14} />} {cents ? "Edit" : "Set budget"}
      </button>
    );
  }
  const submit = (amount: string) =>
    start(async () => {
      const r = await saveBudget(categoryId, amount);
      if (r.ok) setEditing(false);
      else setError(r.error);
    });
  return (
    <form
      className={`flex basis-full flex-wrap items-center gap-2 py-2 ${compact ? "pl-10" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        submit(value);
      }}
    >
      <div className="relative w-32">
        <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3">$</span>
        <input
          autoFocus
          inputMode="decimal"
          className="input tnum min-h-9 pl-6"
          aria-label={`${label} monthly budget`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="per month"
        />
      </div>
      <button type="submit" className="btn-primary min-h-9 px-3 text-sm" disabled={pending}>
        {pending && <Loader2 size={14} className="animate-spin" />} Save
      </button>
      {cents !== null && (
        <button type="button" className="btn-ghost min-h-9 px-3 text-sm text-bad" disabled={pending} onClick={() => submit("")}>
          Remove
        </button>
      )}
      <button type="button" className="btn-ghost min-h-9 px-2 text-sm" onClick={() => setEditing(false)}>
        Cancel
      </button>
      {error && <p className="w-full text-sm text-bad">{error}</p>}
    </form>
  );
}

export function DismissSeries({ id, dismissed }: { id: string; dismissed: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn-ghost min-h-8 px-2 text-xs"
      disabled={pending}
      title={dismissed ? "Show again" : "Not a recurring charge"}
      onClick={() => start(async () => void (await setSeriesDismissed(id, !dismissed)))}
    >
      {pending ? <Loader2 size={14} className="animate-spin" /> : <EyeOff size={14} />}
      <span className={dismissed ? "" : "sr-only sm:not-sr-only"}>{dismissed ? "Restore" : "Hide"}</span>
    </button>
  );
}
