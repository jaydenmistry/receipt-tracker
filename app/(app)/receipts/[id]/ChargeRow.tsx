"use client";

import { useTransition } from "react";
import { toast } from "@/components/Toaster";
import { pickReceipt, refuseMatch } from "../../bank/actions";

/** The bank charge this receipt is matched to, and the way out when it's the wrong one. */
export function ChargeRow({ id, receiptId, account, date, amount, description, editable }: { id: string; receiptId: string; account: string; date: string; amount: string; description: string; editable: boolean }) {
  const [pending, start] = useTransition();
  const separate = () =>
    start(async () => {
      const r = await refuseMatch(id, receiptId);
      if (r.ok) toast({ message: "Kept apart", action: { label: "Undo", run: async () => void (await pickReceipt(id, receiptId)) } });
      else toast({ message: r.error, tone: "error" });
    });
  return (
    <div className="flex min-h-12 flex-wrap items-center gap-x-4 px-4 py-2">
      <span className="min-w-0 flex-[1_1_9rem]">
        <span className="block truncate text-body">{description}</span>
        <span className="block text-footnote text-ink-2">
          {account} · {date}
        </span>
      </span>
      <span className="tnum text-body text-ink-2">{amount}</span>
      {editable && (
        <button type="button" className="hit min-h-11 text-callout text-accent disabled:opacity-60" disabled={pending} onClick={separate}>
          Not this one
        </button>
      )}
    </div>
  );
}
