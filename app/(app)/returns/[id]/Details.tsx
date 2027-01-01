"use client";

import { Check, ChevronRight, Copy, FileDown, Loader2, Pencil, Receipt, Repeat2, Trash2, X } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { GetPdf } from "@/components/GetPdf";
import { FieldRow, Group, Row, sheetInput } from "@/components/Grouped";
import { Sheet } from "@/components/Sheet";
import { SwitchField } from "@/components/Switch";
import { toast } from "@/components/Toaster";
import { centsToInput, formatDate, money, parseMoney } from "@/lib/format";
import type { ReturnView } from "@/lib/send-backs";
import { bringBack, endReturn, removeReturn, reopen, setExpected, setPrivate, turnIntoReceipt, updateReturn } from "../actions";
import { offline, useSaving } from "./NextStep";

const row = "flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left text-body hover:bg-surface-2 active:bg-surface-2 disabled:opacity-60";
const block = "divide-y divide-line overflow-hidden rounded-2xl bg-surface-2";

/** A number they'll have to read out or paste somewhere: a tap copies it. */
function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={`${row} flex-wrap justify-between gap-x-4 gap-y-0.5`}
      onClick={async () => {
        await navigator.clipboard.writeText(value).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      <span className="shrink-0">{label}</span>
      <span className="ml-auto flex min-w-0 items-center gap-2 text-right text-ink-2">
        <span className="tnum min-w-0 wrap-anywhere">{value}</span>
        {copied ? <Check size={16} className="shrink-0 text-good" aria-hidden /> : <Copy size={16} className="shrink-0 text-ink-3" aria-hidden />}
        <span className="sr-only">{copied ? "Copied" : "Copy"}</span>
      </span>
    </button>
  );
}

/** Everything known about a return, and what can be changed. */
export function Details({ x, file, editable }: { x: ReturnView; file: string; editable: boolean }) {
  const { pending, run } = useSaving();
  const [amount, setAmount] = useState({ key: 0, open: false });
  const [edit, setEdit] = useState({ key: 0, open: false });
  const [leaving, leave] = useTransition();
  const full = x.items.filter((i) => i.printed || i.quantity > 1 || x.items.length > 1);
  const open = x.stage !== "done";

  return (
    <>
      <Group title="Details" id="g-details">
        {editable && open ? (
          <button type="button" className={`${row} justify-between`} aria-haspopup="dialog" onClick={() => setAmount((s) => ({ key: s.key + 1, open: true }))}>
            <span>Should come back</span>
            <span className={`ml-auto flex items-center gap-1.5 ${x.expectedCents ? "tnum text-ink-2" : "text-accent"}`}>
              {x.expectedCents ? money(x.expectedCents) : "Say how much"} <ChevronRight size={18} className="text-ink-3" aria-hidden />
            </span>
          </button>
        ) : (
          x.expectedCents !== null && (
            <Row label="Should come back">
              <span className="tnum">{money(x.expectedCents)}</span>
            </Row>
          )
        )}
        {x.sendBy && <Row label="Last day">{formatDate(x.sendBy, "long")}</Row>}
        {x.takeTo && <Row label={x.droppedOn ? "Dropped off at" : "Take it to"}>{x.takeTo}</Row>}
        {x.returnNumber && <CopyRow label="Return number" value={x.returnNumber} />}
        {x.orderNumber && <CopyRow label="Order number" value={x.orderNumber} />}
        {x.trackingNumber && <CopyRow label="Tracking number" value={x.trackingNumber} />}
        {full.length > 0 && (
          <div className="px-4 py-2.5">
            <p className="text-body">{x.items.length > 1 ? "What’s in it" : "On the slip"}</p>
            <ul className="mt-0.5 space-y-1 text-callout text-ink-2">
              {full.map((i, n) => (
                <li key={n}>
                  {i.printed ?? i.name}
                  {i.quantity > 1 && ` (${i.quantity})`}
                </li>
              ))}
            </ul>
          </div>
        )}
        {x.notes && (
          <div className="px-4 py-2.5">
            <p className="text-body">Notes</p>
            <p className="mt-0.5 text-callout whitespace-pre-line text-ink-2">{x.notes}</p>
          </div>
        )}
        {editable && (
          <button type="button" className={`${row} text-accent`} aria-haspopup="dialog" onClick={() => setEdit((s) => ({ key: s.key + 1, open: true }))}>
            <Pencil size={18} aria-hidden /> Edit details
          </button>
        )}
      </Group>

      {(x.droppedOn || x.pdfId) && (
        <div className="flex flex-wrap gap-2">
          {x.droppedOn && x.asks !== "late" && <GetPdf href={`/api/returns/${x.id}/proof`} file={file} label="Get your proof" className="btn-secondary h-12 flex-1" />}
          {x.pdfId && (
            <a href={`/api/files/${x.pdfId}/original`} className="btn-secondary h-12 flex-1" download>
              <FileDown size={17} aria-hidden /> Print the slip
            </a>
          )}
        </div>
      )}

      {editable && x.mine && (
        <Group>
          <SwitchField label="Private" detail="Only you see it, and only you are reminded" checked={x.isPrivate} disabled={pending} onChange={(on) => run(() => setPrivate(x.id, on))} />
        </Group>
      )}

      {/* Last on the screen, as on a receipt: the delete sits below everything there is to read. */}
      {editable && (
        <Group>
          {x.stage === "done" && (
            <button type="button" className={`${row} text-accent`} disabled={pending} onClick={() => run(() => reopen(x.id), "Open again")}>
              <Repeat2 size={19} aria-hidden /> {x.outcome === "refunded" ? "The refund isn’t here after all" : "It isn’t over after all"}
            </button>
          )}
          {x.stage === "waiting" && (
            <>
              <button type="button" className={`${row} text-accent`} disabled={pending} onClick={() => run(() => endReturn(x.id, "replaced"), "Done. They sent another one.", () => reopen(x.id))}>
                <Repeat2 size={19} aria-hidden /> They sent another one instead
              </button>
              <button type="button" className={`${row} text-accent`} disabled={pending} onClick={() => run(() => endReturn(x.id, "given_up"), "No more reminders about it", () => reopen(x.id))}>
                <X size={19} aria-hidden /> Stop waiting for it
              </button>
            </>
          )}
          {x.stage === "to_drop" && x.slip.length > 0 && (
            <button type="button" className={`${row} text-accent`} disabled={pending || leaving} onClick={() => run(() => turnIntoReceipt(x.id))}>
              <Receipt size={19} aria-hidden /> It’s a receipt, not a return
            </button>
          )}
          <button
            type="button"
            className={`${row} text-bad hover:bg-bad-soft`}
            disabled={pending || leaving}
            onClick={() =>
              leave(async () => {
                // Back to the list in the same round trip, sliding back: only a problem returns here.
                toast({ message: `Deleted ${x.title}`, action: { label: "Undo", run: () => void bringBack(x.id) } });
                const root = document.documentElement;
                root.dataset.nav = "back";
                root.dataset.navTo = "/returns";
                const r = await removeReturn(x.id).catch(offline);
                if (!r || r.ok) return;
                delete root.dataset.nav;
                delete root.dataset.navTo;
                toast({ message: r.error, tone: "error" });
              })
            }
          >
            <Trash2 size={19} aria-hidden /> Delete return
          </button>
        </Group>
      )}

      {amount.key > 0 && <AmountSheet key={`a${amount.key}`} x={x} open={amount.open} onClose={() => setAmount((s) => ({ ...s, open: false }))} />}
      {edit.key > 0 && <EditSheet key={`e${edit.key}`} x={x} open={edit.open} onClose={() => setEdit((s) => ({ ...s, open: false }))} />}
    </>
  );
}

/** What should come back: one of their charges, or an amount. Then a refund on a card is known by it. */
function AmountSheet({ x, open, onClose }: { x: ReturnView; open: boolean; onClose: () => void }) {
  const id = useId();
  const { pending, run } = useSaving();
  const [v, setV] = useState(centsToInput(x.expectedCents));
  const cents = parseMoney(v);
  const bad = v.trim() !== "" && (cents === null || cents <= 0);
  const save = (amount: string, chargeId: string | null) => {
    onClose();
    run(() => setExpected(x.id, amount, chargeId));
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="How much should come back?"
      description={x.bought.length ? `Pick what you paid${x.store ? ` ${x.store}` : ""} for it, or type it.` : `${x.store ?? "The store"} says so with the order.`}
      footer={
        <button type="submit" form={`${id}-form`} className="btn-primary h-12 w-full text-body" disabled={pending || bad}>
          {pending && <Loader2 size={17} className="animate-spin" aria-hidden />} Save
        </button>
      }
    >
      <div className="space-y-5">
        {x.bought.length > 0 && (
          <div>
            <h3 className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">Paid {x.store} lately</h3>
            <div className={block}>
              {x.bought.map((y) => (
                <button key={y.id} type="button" className={`${row} justify-between active:bg-line`} onClick={() => save(centsToInput(y.cents), y.id)}>
                  <span className="min-w-0">
                    <span className="tnum block">{money(y.cents)}</span>
                    <span className="block text-footnote text-ink-2">
                      {formatDate(y.date, "day")} · {y.on}
                    </span>
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
                </button>
              ))}
            </div>
          </div>
        )}
        <form
          id={`${id}-form`}
          onSubmit={(e) => {
            e.preventDefault();
            save(v, null);
          }}
        >
          <div className={block}>
            <FieldRow label={x.bought.length ? "Or another" : "Amount"} htmlFor={`${id}-amount`}>
              <input id={`${id}-amount`} className={`${sheetInput} tnum`} inputMode="decimal" autoComplete="off" placeholder="0.00" aria-invalid={bad || undefined} value={v} onChange={(e) => setV(e.target.value)} />
            </FieldRow>
          </div>
        </form>
      </div>
    </Sheet>
  );
}

function EditSheet({ x, open, onClose }: { x: ReturnView; open: boolean; onClose: () => void }) {
  const id = useId();
  const [v, setV] = useState({ what: x.items[0]?.name ?? "", store: x.store ?? "", sendBy: x.sendBy ?? "", takeTo: x.takeTo ?? "", returnNumber: x.returnNumber ?? "", orderNumber: x.orderNumber ?? "", trackingNumber: x.trackingNumber ?? "", notes: x.notes ?? "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const field = (key: keyof typeof v, label: string, max: number, more: React.ComponentProps<"input"> = {}) => (
    <FieldRow label={label} htmlFor={`${id}-${key}`}>
      <input id={`${id}-${key}`} className={sheetInput} maxLength={max} autoComplete="off" value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} {...more} />
    </FieldRow>
  );
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Edit details"
      footer={
        <button type="submit" form={`${id}-form`} className="btn-primary h-12 w-full text-body" disabled={pending}>
          {pending && <Loader2 size={17} className="animate-spin" aria-hidden />} Save
        </button>
      }
    >
      <form
        id={`${id}-form`}
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const r = await updateReturn(x.id, v, x.items).catch(offline);
            if (r.ok) onClose();
            else setError(r.error);
          });
        }}
      >
        <div className={block}>
          {field("what", "What is it?", 200)}
          {field("store", "Goes back to", 100)}
          {field("sendBy", "Last day", 10, { type: "date" })}
          {field("takeTo", "Take it to", 100, { placeholder: "Kohl’s, UPS…" })}
        </div>
        <div className={block}>
          {field("returnNumber", "Return number", 60)}
          {field("orderNumber", "Order number", 60)}
          {field("trackingNumber", "Tracking", 60)}
        </div>
        <div className="rounded-2xl bg-surface-2 px-4 py-3">
          <label className="mb-1.5 block text-footnote font-semibold text-ink-2" htmlFor={`${id}-notes`}>
            Notes
          </label>
          <textarea id={`${id}-notes`} rows={2} className="input bg-surface py-2.5" maxLength={1000} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} />
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad">
            {error}
          </p>
        )}
      </form>
    </Sheet>
  );
}
