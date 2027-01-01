"use client";

import { Loader2 } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { FieldRow, Group, sheetInput } from "@/components/Grouped";
import { SwitchField } from "@/components/Switch";
import { useBusy } from "@/lib/client/busy";
import type { SetupAccount } from "@/lib/plaid/connections";
import { endConnection, saveSetup } from "./actions";

const START = [
  [0, "Today"],
  [30, "30 days ago"],
  [90, "3 months ago"],
  [365, "A year ago"],
] as const;

export function SetupForm({ id, more, forRefunds, accounts }: { id: string; /** The bank was set up before, and these are new there. */ more: boolean; /** They came to have refunds noticed: that's how each starts out. */ forRefunds: boolean; accounts: SetupAccount[] }) {
  useBusy(true);
  const uid = useId();
  const [rows, setRows] = useState(() => accounts.map((a) => ({ ...a, use: !a.already, label: a.existing ?? a.name, shared: false, onlyRefunds: forRefunds })));
  const [days, setDays] = useState<(typeof START)[number][0]>(30);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (i: number, x: Partial<(typeof rows)[number]>) => setRows((l) => l.map((r, n) => (n === i ? { ...r, ...x } : r)));
  const used = rows.filter((r) => r.use);
  const quiet = used.length > 0 && used.every((r) => r.onlyRefunds);
  /** What using one means. */
  const note = (r: (typeof rows)[number]) => {
    if (r.already) return "This one comes in through another connection already.";
    if (!r.use) return undefined;
    if (r.onlyRefunds) return "We keep refunds, and a charge that takes one back. The family only sees those for a return.";
    if (r.existing) return `Carries on from ${r.existing}, with the charges you already uploaded.`;
    return r.kind === "card" ? "Everyone in the household sees a card’s charges." : undefined;
  };

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await saveSetup({ id, days, forRefunds, accounts: used.map((x) => ({ id: x.id, name: x.label, shared: x.shared, onlyRefunds: x.onlyRefunds })) });
          if (r && !r.ok) setError(r.error);
        });
      }}
    >
      {rows.map((r, i) => (
        <Group key={r.id} note={note(r)}>
          <SwitchField label={<span className="font-medium">{r.name}</span>} detail={<span className="tnum">{[r.kind === "card" ? "Credit card" : "Bank account", r.last4 && `···· ${r.last4}`].filter(Boolean).join(" · ")}</span>} checked={r.use} disabled={pending} onChange={(use) => set(i, { use })} />
          {r.use && <SwitchField label="Only notice refunds" detail="Nobody sees what else is on it" checked={r.onlyRefunds} disabled={pending} onChange={(onlyRefunds) => set(i, { onlyRefunds })} />}
          {r.use && (!r.existing || r.onlyRefunds) && (
            <FieldRow label="Name here" htmlFor={`${uid}-name-${i}`}>
              <input id={`${uid}-name-${i}`} className={sheetInput} required maxLength={60} value={r.label} onChange={(e) => set(i, { label: e.target.value })} />
            </FieldRow>
          )}
          {r.use && !r.existing && !r.onlyRefunds && r.kind === "checking" && (
            <SwitchField label="Share with the household" detail="Off: only you see its charges" checked={r.shared} disabled={pending} onChange={(shared) => set(i, { shared })} />
          )}
        </Group>
      ))}
      {rows.length === 0 && <p className="card px-4 py-8 text-center text-callout text-ink-2">There are no cards or bank accounts in what you picked.</p>}
      {rows.length > 0 && !quiet && (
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
          {pending && <Loader2 size={18} className="animate-spin" aria-hidden />} {quiet ? "Notice refunds" : "Bring in charges"}
        </button>
        <button
          type="button"
          className={`btn-ghost h-auto min-h-11 w-full py-2 ${more ? "" : "text-bad"}`}
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await (more ? saveSetup({ id, days, forRefunds, accounts: [] }) : endConnection(id));
              if (r && !r.ok) setError(r.error);
            })
          }
        >
          {more ? "No, leave it out" : "Disconnect this bank"}
        </button>
      </div>
    </form>
  );
}
