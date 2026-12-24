"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { choosePurchase, type PurchaseChoice } from "@/app/(app)/receipts/actions";
import { PickList } from "@/components/PickList";
import { Sheet } from "@/components/Sheet";

/** Every purchase a return could be from, to pick one by hand: the same store first. */
export function PurchasePicker({ open, onClose, returnId, onPick }: { open: boolean; onClose: () => void; returnId: string; onPick: (receiptId: string) => void }) {
  const [choices, setChoices] = useState<PurchaseChoice[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open || choices) return;
    let live = true;
    choosePurchase(returnId).then(
      (list) => live && setChoices(list),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [open, choices, returnId]);
  return (
    <Sheet open={open} onClose={onClose} title="Which purchase was it?" description="From the year before the return, the same store first.">
      {failed ? (
        <p className="py-6 text-center text-callout text-bad">Couldn’t load your purchases. Close this and try again.</p>
      ) : choices ? (
        <PickList choices={choices} label="Search stores and items" onPick={(c) => onPick(c.id)} />
      ) : (
        <Loader2 size={22} className="mx-auto my-8 animate-spin text-ink-3" aria-label="Loading" />
      )}
    </Sheet>
  );
}
