"use client";

import { Loader2, Plus, Undo2 } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";
import { closeTracking, type Outcome, reopenTracking, trackPurchase } from "./actions";

/** "I kept it" or "I returned it" while something can still go back, or an end to a warranty's reminders. The toast can undo any of them. */
export function TrackingButtons({ id, part }: { id: string; part: "return" | "warranty" }) {
  const [pending, start] = useTransition();
  const close = (how: Outcome, message: string) =>
    start(async () => {
      const r = await closeTracking(id, how);
      if (!r.ok) return void toast({ message: r.error, tone: "error" });
      toast({ message, action: { label: "Undo", run: () => void reopenTracking(id, how).then((u) => !u.ok && toast({ message: u.error, tone: "error" })) } });
    });
  const button = "btn-secondary h-auto min-h-11 flex-1 px-3 py-1.5 text-callout whitespace-nowrap sm:flex-none";
  if (part === "warranty") {
    return (
      <button type="button" className="btn-ghost hit -mr-2 min-h-9 px-2 text-callout text-ink-2" disabled={pending} onClick={() => close("stop", "No more reminders about it")}>
        Stop tracking
      </button>
    );
  }
  return (
    <span className="flex w-full gap-2 sm:w-auto">
      <button type="button" className={button} disabled={pending} onClick={() => close("kept", "Kept. No more reminders to return it.")}>
        I kept it
      </button>
      <button type="button" className={button} disabled={pending} onClick={() => close("returned", "Returned. Add the refund receipt too, so it comes off your spending.")}>
        I returned it
      </button>
    </span>
  );
}

export function TrackAgain({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className="btn-ghost hit -mr-2 min-h-9 shrink-0 px-2 text-callout" disabled={pending} onClick={() => start(async () => void (await reopenTracking(id)))}>
      {pending ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Undo2 size={15} aria-hidden />} Track again
    </button>
  );
}

/** On a receipt: start tracking a return window and/or warranty by hand, in a sheet. */
export function TrackPurchaseForm({ receiptId, defaultName, defaultReturnBy }: { receiptId: string; defaultName: string; defaultReturnBy: string }) {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(0);
  return (
    <>
      <button
        type="button"
        className="btn-ghost -ml-2 text-callout text-accent"
        onClick={() => {
          setOpened((n) => n + 1);
          setOpen(true);
        }}
      >
        <Plus size={16} aria-hidden /> Track a return or warranty
      </button>
      <TrackSheet key={opened} open={open} onClose={() => setOpen(false)} receiptId={receiptId} defaultName={defaultName} defaultReturnBy={defaultReturnBy} />
    </>
  );
}

function TrackSheet({ open, onClose, receiptId, defaultName, defaultReturnBy }: { open: boolean; onClose: () => void; receiptId: string; defaultName: string; defaultReturnBy: string }) {
  const id = useId();
  const [itemName, setItemName] = useState(defaultName);
  const [returnBy, setReturnBy] = useState(defaultReturnBy);
  const [warrantyUntil, setWarrantyUntil] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Track a return or warranty"
      description="You'll get a reminder a week and two days before a return window closes, and a month before a warranty ends."
      footer={
        <button type="submit" form={`${id}-form`} className="btn-primary h-12 w-full text-body" disabled={pending || !itemName.trim() || (!returnBy && !warrantyUntil)}>
          {pending && <Loader2 size={16} className="animate-spin" aria-hidden />} Start tracking
        </button>
      }
    >
      <form
        id={`${id}-form`}
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const r = await trackPurchase({ receiptId, itemName, returnBy, warrantyUntil });
            if (r.ok) onClose();
            else setError(r.error);
          });
        }}
      >
        <div>
          <label className="block px-4 pb-1.5 text-footnote font-semibold text-ink-2" htmlFor={`${id}-name`}>
            What is it?
          </label>
          <input id={`${id}-name`} className="input" value={itemName} onChange={(e) => setItemName(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block px-4 pb-1.5 text-footnote font-semibold text-ink-2" htmlFor={`${id}-return`}>
              Return by
            </label>
            <input id={`${id}-return`} type="date" className="input" value={returnBy} onChange={(e) => setReturnBy(e.target.value)} />
          </div>
          <div>
            <label className="block px-4 pb-1.5 text-footnote font-semibold text-ink-2" htmlFor={`${id}-warranty`}>
              Warranty until
            </label>
            <input id={`${id}-warranty`} type="date" className="input" value={warrantyUntil} onChange={(e) => setWarrantyUntil(e.target.value)} />
          </div>
        </div>
        <p className="px-4 text-footnote text-ink-2">Fill in either date, or both.</p>
        {error && (
          <p className="px-4 text-callout text-bad" role="alert">
            {error}
          </p>
        )}
      </form>
    </Sheet>
  );
}
