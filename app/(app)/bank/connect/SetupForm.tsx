"use client";

import { Loader2 } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { FieldRow, Group, sheetInput, Switch } from "@/components/Grouped";
import type { SetupAccount } from "@/lib/plaid/connections";
import { endConnection, saveSetup } from "./actions";

const START = [
  [0, "Today"],
  [30, "30 days ago"],
  [90, "3 months ago"],
  [365, "A year ago"],
] as const;

export function SetupForm({ id, accounts }: { id: string; accounts: SetupAccount[] }) {
  const uid = useId();
  const [rows, setRows] = useState(() => accounts.map((a) => ({ ...a, use: !a.already, label: a.existing ?? a.name, shared: false })));
  const [days, setDays] = useState<(typeof START)[number][0]>(30);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (i: number, x: Partial<(typeof rows)[number]>) => setRows((l) => l.map((r, n) => (n === i ? { ...r, ...x } : r)));
  const used = rows.filter((r) => r.use);

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await saveSetup({ id, days, accounts: used.map((x) => ({ id: x.id, name: x.label, shared: x.shared })) });
          if (r && !r.ok) setError(r.error);
        });
      }}
    >
      {rows.map((r, i) => (
        <Group key={r.id} note={r.already ? "This one comes in through another connection already." : r.existing && r.use ? `Carries on from ${r.existing}, with the charges you already uploaded.` : r.kind === "card" && r.use ? "Everyone in the household sees a card’s charges." : undefined}>
          <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
            <label htmlFor={`${uid}-use-${i}`} className="min-w-0">
              <span className="block text-body font-medium">{r.name}</span>
              <span className="tnum block text-footnote text-ink-2">{[r.kind === "card" ? "Credit card" : "Bank account", r.last4 && `···· ${r.last4}`].filter(Boolean).join(" · ")}</span>
            </label>
            <Switch id={`${uid}-use-${i}`} checked={r.use} disabled={pending} onChange={(use) => set(i, { use })} />
          </div>
          {r.use && !r.existing && (
            <FieldRow label="Name here" htmlFor={`${uid}-name-${i}`}>
              <input id={`${uid}-name-${i}`} className={sheetInput} required maxLength={60} value={r.label} onChange={(e) => set(i, { label: e.target.value })} />
            </FieldRow>
          )}
          {r.use && !r.existing && r.kind === "checking" && (
            <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
              <label htmlFor={`${uid}-share-${i}`} className="min-w-0">
                <span className="block text-body">Share with the household</span>
                <span className="block text-footnote text-ink-2">Off: only you see its charges</span>
              </label>
              <Switch id={`${uid}-share-${i}`} checked={r.shared} disabled={pending} onChange={(shared) => set(i, { shared })} />
            </div>
          )}
        </Group>
      ))}
      {rows.length === 0 && <p className="card px-4 py-8 text-center text-callout text-ink-2">There are no cards or bank accounts in what you picked.</p>}
      {rows.length > 0 && (
        <Group note="Charges from before you started saving receipts would all show up as having none.">
          <FieldRow label="Bring in charges since" htmlFor={`${uid}-days`}>
            <select id={`${uid}-days`} className={`${sheetInput} field`} value={days} disabled={pending} onChange={(e) => setDays(Number(e.target.value) as typeof days)}>
              {START.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </FieldRow>
        </Group>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad">
          {error}
        </p>
      )}
      <div className="space-y-2">
        <button type="submit" className="btn-primary h-auto min-h-12 w-full py-2 text-body" disabled={pending || used.length === 0}>
          {pending && <Loader2 size={18} className="animate-spin" aria-hidden />} Bring in charges
        </button>
        <button
          type="button"
          className="btn-ghost h-auto min-h-11 w-full py-2 text-bad"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await endConnection(id);
              if (!r.ok) setError(r.error);
            })
          }
        >
          Disconnect this bank
        </button>
      </div>
    </form>
  );
}
