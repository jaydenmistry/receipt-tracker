"use client";

import { ChevronRight, Loader2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Group } from "@/components/Grouped";
import { PurchasePicker } from "@/components/PurchasePicker";
import { toast } from "@/components/Toaster";
import { formatDate, money } from "@/lib/format";
import { setReturnOf } from "../actions";

export interface Related {
  id: string;
  merchantName: string | null;
  date: string | null;
  totalCents: number | null;
}

function ReceiptRow({ x, amount }: { x: Related; amount: string }) {
  return (
    <Link href={`/receipts/${x.id}`} data-nav="forward" className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-surface-2 active:bg-surface-2">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body">{x.merchantName ?? "Unknown store"}</span>
        <span className="block text-footnote text-ink-2">{formatDate(x.date, "long")}</span>
      </span>
      <span className="tnum shrink-0 text-body text-ink-2">{amount}</span>
      <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
    </Link>
  );
}

/** On a return: the purchase it's from, or that it isn't here, which is fine. */
export function ReturnOf({ id, purchase, editable }: { id: string; purchase: Related | null; editable: boolean }) {
  const [picking, setPicking] = useState(false);
  const [pending, start] = useTransition();
  const say = (purchaseId: string | null, message: string) =>
    start(async () => {
      const r = await setReturnOf(id, purchaseId).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
      if (!r.ok) return void toast({ message: r.error, tone: "error" });
      const was = purchase?.id;
      toast({ message, ...(purchaseId === null && was ? { action: { label: "Undo", run: () => say(was, "Put back") } } : {}) });
    });
  const row = "flex min-h-12 w-full items-center gap-3 px-4 text-left text-body text-accent hover:bg-surface-2 disabled:opacity-60";
  return (
    <Group title="Returned from" id="g-return" note={purchase ? undefined : "The refund counts either way. If you add the original receipt later, it’s matched by itself."}>
      {purchase ? <ReceiptRow x={purchase} amount={money(purchase.totalCents)} /> : <p className="px-4 py-3 text-body text-ink-2">The original receipt isn’t here</p>}
      {editable && (
        <button type="button" className={row} disabled={pending} onClick={() => setPicking(true)}>
          {pending && <Loader2 size={18} className="animate-spin" aria-hidden />}
          {purchase ? "Pick a different purchase" : "Pick the purchase"}
        </button>
      )}
      {editable && purchase && (
        <button type="button" className={row} disabled={pending} onClick={() => say(null, "Taken off that purchase")}>
          It isn’t from this one
        </button>
      )}
      {editable && (
        <PurchasePicker
          open={picking}
          onClose={() => setPicking(false)}
          returnId={id}
          onPick={(purchaseId) => {
            setPicking(false);
            say(purchaseId, "Matched to that purchase");
          }}
        />
      )}
    </Group>
  );
}

/** On a purchase: what came back of it. */
export function GivenBack({ returns }: { returns: Related[] }) {
  const cents = returns.reduce((s, x) => s - Math.min(0, x.totalCents ?? 0), 0);
  return (
    <Group
      title={
        <span className="flex items-center gap-1.5">
          <Undo2 size={14} aria-hidden /> Returned
        </span>
      }
      id="g-returned"
      note={returns.length > 1 ? <span className="tnum">{money(cents)} back in all</span> : undefined}
    >
      {returns.map((x) => (
        <ReceiptRow key={x.id} x={x} amount={(x.totalCents ?? 0) < 0 ? `${money(-x.totalCents!)} back` : "Exchange"} />
      ))}
    </Group>
  );
}
