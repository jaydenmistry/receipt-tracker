"use client";

import { Loader2, RotateCw } from "lucide-react";
import { useState, useTransition } from "react";
import { retryFailedReceipts, setAiProvider } from "./actions";

export function ProviderSwitch({ choice, apiKeyAvailable, locked }: { choice: "subscription" | "api"; apiKeyAvailable: boolean; locked: string | null }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const options = [
    { value: "subscription" as const, label: "Claude subscription", hint: "Uses your Claude plan. No per-receipt cost; pauses when you hit the plan's usage limit." },
    { value: "api" as const, label: "API key", hint: apiKeyAvailable ? "Pay per receipt (a cent or two each). Never pauses for usage limits." : "Add RECEIPT_ANTHROPIC_API_KEY on the server to use this." },
  ];
  return (
    <fieldset disabled={pending || Boolean(locked)}>
      <legend className="sr-only">How Claude is billed</legend>
      <div className="space-y-2">
        {options.map((o) => {
          const disabled = o.value === "api" && !apiKeyAvailable;
          return (
            <label key={o.value} className={`flex gap-3 rounded-2xl border p-3 ${choice === o.value ? "border-accent bg-accent-soft/50" : "border-line"} ${disabled ? "opacity-55" : "cursor-pointer"}`}>
              <input
                type="radio"
                name="ai-provider"
                className="mt-1 accent-[var(--color-accent)]"
                checked={choice === o.value}
                disabled={disabled}
                onChange={() =>
                  start(async () => {
                    setError(null);
                    const r = await setAiProvider(o.value);
                    if (!r.ok) setError(r.error);
                  })
                }
              />
              <span className="min-w-0">
                <span className="block text-callout font-medium">{o.label}</span>
                <span className="block text-callout wrap-anywhere text-ink-2">{o.hint}</span>
              </span>
            </label>
          );
        })}
      </div>
      {locked && <p className="mt-2 text-footnote text-ink-3">{locked}</p>}
      {pending && (
        <p className="mt-2 flex items-center gap-1.5 text-footnote text-ink-3">
          <Loader2 size={12} className="animate-spin" /> Switching…
        </p>
      )}
      {error && <p className="mt-2 text-callout text-bad">{error}</p>}
    </fieldset>
  );
}

export function RetryFailed({ count }: { count: number }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div>
      <button
        type="button"
        className="btn-ghost -ml-2 text-callout text-accent"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await retryFailedReceipts();
            setNote(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
          })
        }
      >
        {pending ? <Loader2 size={15} className="animate-spin" /> : <RotateCw size={15} />} Read {count === 1 ? "it" : `all ${count}`} again
      </button>
      {note && <p className={`text-callout ${note.ok ? "text-ink-2" : "text-bad"}`}>{note.text}</p>}
    </div>
  );
}
