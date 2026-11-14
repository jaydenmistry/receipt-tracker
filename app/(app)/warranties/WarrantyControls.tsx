"use client";

import { Check, Loader2, Plus, Undo2 } from "lucide-react";
import { useState, useTransition } from "react";
import { closeTracking, reopenTracking, trackPurchase } from "./actions";

/** Done (close a return window or a whole warranty) or Track again (reopen). */
export function WarrantyToggle({ id, closed, part = "all" }: { id: string; closed: boolean; part?: "return" | "all" }) {
  const [pending, start] = useTransition();
  const title = closed ? "Track again" : part === "return" ? "Done with the return window (kept or returned it)" : "Done with this (no longer own it, or the warranty is used up)";
  return (
    <button
      type="button"
      className="btn-ghost min-h-8 px-2 text-footnote"
      disabled={pending}
      onClick={() => start(async () => void (await (closed ? reopenTracking(id) : closeTracking(id, part))))}
      title={title}
    >
      {pending ? <Loader2 size={14} className="animate-spin" /> : closed ? <Undo2 size={14} /> : <Check size={14} />}
      {closed ? "Track again" : "Done"}
    </button>
  );
}

/** On a receipt: start tracking a return window and/or warranty by hand. */
export function TrackPurchaseForm({ receiptId, defaultName, defaultReturnBy }: { receiptId: string; defaultName: string; defaultReturnBy: string }) {
  const [open, setOpen] = useState(false);
  const [itemName, setItemName] = useState(defaultName);
  const [returnBy, setReturnBy] = useState(defaultReturnBy);
  const [warrantyUntil, setWarrantyUntil] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <button type="button" className="btn-ghost -ml-2 text-callout text-accent" onClick={() => setOpen(true)}>
        <Plus size={16} /> Track a return or warranty
      </button>
    );
  }
  return (
    <form
      className="card space-y-3 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await trackPurchase({ receiptId, itemName, returnBy, warrantyUntil });
          if (r.ok) setOpen(false);
          else setError(r.error);
        });
      }}
    >
      <div>
        <label className="label" htmlFor="tw-name">
          What is it?
        </label>
        <input id="tw-name" className="input" value={itemName} onChange={(e) => setItemName(e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="tw-return">
            Return by
          </label>
          <input id="tw-return" type="date" className="input" value={returnBy} onChange={(e) => setReturnBy(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="tw-warranty">
            Warranty until
          </label>
          <input id="tw-warranty" type="date" className="input" value={warrantyUntil} onChange={(e) => setWarrantyUntil(e.target.value)} />
        </div>
      </div>
      {error && <p className="text-callout text-bad">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending && <Loader2 size={16} className="animate-spin" />} Start tracking
        </button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      <p className="text-footnote text-ink-3">You&apos;ll get a reminder a week and two days before a return window closes, and a month before a warranty ends.</p>
    </form>
  );
}
