"use client";

import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "@/components/Toaster";
import { money } from "@/lib/format";
import { recordPayment, removePayment, setNotRepayment } from "./actions";

/** Money that came into your account and looks like someone paying you back. Nothing counts until you say so. */
export function RepaymentQuestion({ chargeId, date, when, cents, description, party, name, net }: { chargeId: string; date: string; when: string; cents: number; description: string; party: string; name: string; net: number }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const answer = (yes: boolean) =>
    start(async () => {
      setError(null);
      if (yes) {
        const r = await recordPayment({ other: party, direction: "in", cents, date, method: /zelle/i.test(description) ? "zelle" : "other", chargeId });
        if (!r.ok) return setError(r.error);
        toast({ message: `${name} paid you ${money(cents)}`, action: { label: "Undo", run: () => void removePayment(r.id) } });
      } else {
        const r = await setNotRepayment(chargeId, true);
        if (!r.ok) return setError(r.error);
        toast({ message: "Left out", action: { label: "Undo", run: () => void setNotRepayment(chargeId, false) } });
      }
    });
  const rest = net - cents;
  return (
    <section className="card space-y-3 p-4" aria-label={`Payment from ${name}?`}>
      <div>
        <h2 className="text-headline">
          Did {name} pay you back {money(cents)}?
        </h2>
        <p className="mt-1 text-callout break-words text-ink-2">
          {description}, {when}
        </p>
        <p className="mt-1 text-callout text-ink-2">{rest === 0 ? "That settles everything." : rest > 0 ? `${money(rest)} would be left.` : `That’s ${money(-rest)} more than ${name} owed.`}</p>
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn-secondary flex-1" disabled={pending} onClick={() => answer(false)}>
          No
        </button>
        <button type="button" className="btn-primary flex-1" disabled={pending} onClick={() => answer(true)}>
          {pending && <Loader2 size={16} className="animate-spin" aria-hidden />} Yes
        </button>
      </div>
      {error && (
        <p role="alert" className="text-callout text-bad">
          {error}
        </p>
      )}
    </section>
  );
}
