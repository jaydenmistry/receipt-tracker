"use client";

import { FileText, Loader2, Share, X } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { FieldRow, sheetInput } from "@/components/Grouped";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";
import { centsToInput, money, parseMoney } from "@/lib/format";
import { METHODS } from "@/lib/split/statement";
import { type PaymentInput, recordPayment, removePayment } from "../actions";

/** Writes down a payment that was made some other way. */
export function SettleUp({ party, name, net, today }: { party: string; name: string; net: number; today: string }) {
  const id = useId();
  const fresh = () => ({ direction: (net < 0 ? "out" : "in") as PaymentInput["direction"], amount: net === 0 ? "" : centsToInput(Math.abs(net)), date: today, method: "zelle" as PaymentInput["method"] });
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(fresh);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const cents = parseMoney(v.amount);
  const edit = (patch: Partial<typeof v>) => setV((s) => ({ ...s, ...patch }));
  const save = () =>
    start(async () => {
      setError(null);
      const r = await recordPayment({ other: party, direction: v.direction, cents: cents!, date: v.date, method: v.method, chargeId: null });
      if (!r.ok) return setError(r.error);
      setOpen(false);
      toast({ message: v.direction === "in" ? `${name} paid you ${money(cents)}` : `You paid ${name} ${money(cents)}`, action: { label: "Undo", run: () => void removePayment(r.id) } });
    });
  return (
    <>
      <button
        type="button"
        className={`${net === 0 ? "btn-secondary" : "btn-primary"} basis-full whitespace-nowrap sm:flex-1 sm:basis-auto`}
        aria-haspopup="dialog"
        onClick={() => {
          setV(fresh());
          setError(null);
          setOpen(true);
        }}
      >
        {net === 0 ? "Add a payment" : "Settle up"}
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={net === 0 ? "Add a payment" : "Settle up"}
        description="This only writes it down. No money is sent."
        footer={
          <button type="submit" form={`${id}-form`} className="btn-primary h-12 w-full text-body" disabled={pending || !cents || cents <= 0 || !v.date}>
            {pending && <Loader2 size={18} className="animate-spin" aria-hidden />} Save
          </button>
        }
      >
        <form
          id={`${id}-form`}
          className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (cents && cents > 0) save();
          }}
        >
          <FieldRow label="Who paid" htmlFor={`${id}-who`}>
            <select id={`${id}-who`} className={`${sheetInput} field`} value={v.direction} onChange={(e) => edit({ direction: e.target.value as PaymentInput["direction"] })}>
              <option value="in">{name} paid me</option>
              <option value="out">I paid {name}</option>
            </select>
          </FieldRow>
          <FieldRow label="Amount" htmlFor={`${id}-amount`}>
            <input id={`${id}-amount`} className={`${sheetInput} tnum max-w-40`} inputMode="decimal" autoComplete="off" placeholder="0.00" value={v.amount} aria-invalid={(v.amount !== "" && cents === null) || undefined} onChange={(e) => edit({ amount: e.target.value })} />
          </FieldRow>
          <FieldRow label="Date" htmlFor={`${id}-date`}>
            <input id={`${id}-date`} type="date" required max={today} className={`${sheetInput} max-w-48`} value={v.date} onChange={(e) => edit({ date: e.target.value })} />
          </FieldRow>
          <FieldRow label="How" htmlFor={`${id}-how`}>
            <select id={`${id}-how`} className={`${sheetInput} field`} value={v.method} onChange={(e) => edit({ method: e.target.value as PaymentInput["method"] })}>
              {Object.entries(METHODS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </FieldRow>
        </form>
        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad">
            {error}
          </p>
        )}
      </Sheet>
    </>
  );
}

export function RemovePayment({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      aria-label="Remove this payment"
      disabled={pending}
      className="pressable -mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-2"
      onClick={() =>
        start(async () => {
          const r = await removePayment(id);
          if (!r.ok) return void toast({ message: r.error, tone: "error" });
          toast({ message: "Payment removed", action: { label: "Undo", run: () => void recordPayment(r.was) } });
        })
      }
    >
      {pending ? <Loader2 size={17} className="animate-spin" aria-hidden /> : <X size={18} aria-hidden />}
    </button>
  );
}

/** The phone's share sheet, or the clipboard where there isn't one; and a PDF. */
export function ShareBalance({ text, pdf }: { text: string; pdf: string }) {
  const share = async () => {
    try {
      if (navigator.share) return await navigator.share({ text });
      await navigator.clipboard.writeText(text);
      toast({ message: "Copied" });
    } catch (e) {
      // Closing the share sheet isn't a problem.
      if (!(e instanceof DOMException && e.name === "AbortError")) toast({ message: "Couldn’t share it.", tone: "error" });
    }
  };
  return (
    <>
      <button type="button" className="btn-secondary flex-1" onClick={share}>
        <Share size={17} aria-hidden /> Share
      </button>
      <a href={pdf} download className="btn-secondary flex-1 sm:flex-none">
        <FileText size={17} aria-hidden /> PDF
      </a>
    </>
  );
}
