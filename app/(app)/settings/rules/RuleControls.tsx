"use client";

import { Loader2, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { deleteRule, setRuleCategory } from "./actions";

export function RuleCategorySelect({ id, categoryId, options, label }: { id: string; categoryId: string; options: { id: string; label: string }[]; label: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <select
        className="input min-h-9 py-1 text-sm"
        aria-label={label}
        defaultValue={categoryId}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          start(async () => {
            setError(null);
            const r = await setRuleCategory(id, next);
            if (!r.ok) setError(r.error);
          });
        }}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {error && <p className="mt-1 text-xs text-bad">{error}</p>}
    </div>
  );
}

export function DeleteRule({ id, label }: { id: string; label: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn-ghost size-9 min-h-9 shrink-0 p-0 text-ink-3 hover:text-bad"
      aria-label={label}
      disabled={pending}
      onClick={() => start(async () => void (await deleteRule(id)))}
    >
      {pending ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
    </button>
  );
}
