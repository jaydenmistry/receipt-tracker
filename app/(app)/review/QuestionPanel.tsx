"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { PhotoButton } from "@/components/PhotoButton";
import { PickList } from "@/components/PickList";
import { PurchasePicker } from "@/components/PurchasePicker";
import { RetakeButton } from "@/components/RetakeButton";
import { Sheet } from "@/components/Sheet";
import { formatDate, money, parseMoney } from "@/lib/format";
import type { Answer, Question } from "@/lib/questions";
import type { ReviewItem } from "./ReviewStack";

export interface CategoryChoice {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
}

const big = "h-auto min-h-14 w-full py-2 text-headline";

/** One question about the receipt above it, with the likely answers as big buttons. Mount with a fresh key per question. */
export function QuestionPanel({ r, q, onView, today, yesterday, categories, busy, onAnswer, onDelete, onCut, onRetaken, onUnsure }: { r: ReviewItem; q: Question; /** Opens a photo full screen. */ onView: (photoId: string) => void; today: string; yesterday: string; categories: CategoryChoice[]; busy: boolean; onAnswer: (a: Answer) => void; onDelete: (why: "copy" | "not a receipt") => void; onCut: () => void; onRetaken: () => void; onUnsure: () => void }) {
  const id = useId();
  const [typing, setTyping] = useState(q.kind === "total" && !q.confirm);
  const [amount, setAmount] = useState("");
  const [picking, setPicking] = useState(false);
  const [day, setDay] = useState("");
  const [more, setMore] = useState(false);
  const cents = parseMoney(amount);

  const ask = (title: string, detail?: React.ReactNode) => (
    <div>
      <h2 className="text-title text-balance">{title}</h2>
      {detail && <p className="mt-1 text-callout text-ink-2">{detail}</p>}
    </div>
  );
  const where = [r.merchantName ?? "Unknown store", q.kind !== "date" && r.purchaseDate ? formatDate(r.purchaseDate) : null, q.kind !== "total" && r.totalCents !== null ? money(r.totalCents) : null].filter(Boolean).join(" · ");

  let body: React.ReactNode;
  if (q.kind === "receipt")
    body = (
      <>
        {ask("Is this a receipt?")}
        <button type="button" className={`btn-primary ${big}`} disabled={busy} onClick={() => onAnswer({ kind: "receipt" })}>
          Yes
        </button>
        <button type="button" className={`btn-secondary ${big}`} disabled={busy} onClick={() => onDelete("not a receipt")}>
          No, delete it
        </button>
      </>
    );
  else if (q.kind === "several")
    body = (
      <>
        {ask("Are there several receipts in this photo?", "Each one can be cut out and saved on its own.")}
        <button type="button" className={`btn-primary ${big}`} disabled={busy} onClick={onCut}>
          {busy && <Loader2 size={18} className="animate-spin" aria-hidden />} Yes, separate them
        </button>
        <button type="button" className={`btn-secondary ${big}`} disabled={busy} onClick={() => onAnswer({ kind: "several" })}>
          No, just one
        </button>
      </>
    );
  else if (q.kind === "duplicate" && r.other)
    body = (
      <>
        {ask("Is this the same receipt?", "We have one that looks like it:")}
        <div className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3">
          {r.other.pages[0] && <PhotoButton id={r.other.pages[0].id} of="the receipt we have" className="h-28 w-20 rounded-lg" onOpen={() => onView(r.other!.pages[0]!.id)} />}
          <span className="min-w-0">
            <span className="block truncate text-body font-medium">{r.other.merchantName ?? "Unknown store"}</span>
            <span className="block text-callout text-ink-2">{formatDate(r.other.purchaseDate)}</span>
            <span className="tnum block text-callout text-ink-2">{money(r.other.totalCents)}</span>
          </span>
        </div>
        <button type="button" className={`btn-secondary ${big}`} disabled={busy} onClick={() => onDelete("copy")}>
          Yes, remove the new one
        </button>
        <button type="button" className={`btn-secondary ${big}`} disabled={busy} onClick={() => onAnswer({ kind: "duplicate" })}>
          No, keep both
        </button>
      </>
    );
  else if (q.kind === "total")
    body = typing ? (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (cents !== null) onAnswer({ kind: "total", cents });
        }}
      >
        <label htmlFor={`${id}-total`} className="block text-title">
          What’s the total?
        </label>
        <span className="relative block">
          <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-[1.75rem] font-semibold text-ink-3" aria-hidden>
            $
          </span>
          <input id={`${id}-total`} className="input tnum h-16 pl-11 text-[1.75rem] font-semibold select-text" inputMode="decimal" autoComplete="off" autoFocus={q.confirm} placeholder="0.00" value={amount} aria-invalid={(amount !== "" && cents === null) || undefined} onChange={(e) => setAmount(e.target.value)} />
        </span>
        <button type="submit" className={`btn-primary ${big}`} disabled={busy || cents === null}>
          {busy && <Loader2 size={18} className="animate-spin" aria-hidden />} Save
        </button>
      </form>
    ) : (
      <>
        {ask(`Is the total ${money(r.totalCents)}?`)}
        <button type="button" className={`btn-primary ${big}`} disabled={busy} onClick={() => onAnswer({ kind: "total", cents: r.totalCents! })}>
          Yes
        </button>
        <button type="button" className={`btn-secondary ${big}`} disabled={busy} onClick={() => setTyping(true)}>
          No, type it
        </button>
      </>
    );
  else if (q.kind === "date")
    body = picking ? (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (day) onAnswer({ kind: "date", date: day });
        }}
      >
        <label htmlFor={`${id}-day`} className="block text-title">
          Which day was it?
        </label>
        <input id={`${id}-day`} type="date" className="input h-14 text-headline" max={today} value={day} onChange={(e) => setDay(e.target.value)} />
        <button type="submit" className={`btn-primary ${big}`} disabled={busy || !day}>
          Save
        </button>
      </form>
    ) : (
      <>
        {ask("When was this?")}
        {q.keep && r.purchaseDate && (
          <button type="button" className={`btn-primary ${big}`} disabled={busy} onClick={() => onAnswer({ kind: "date", date: r.purchaseDate! })}>
            {formatDate(r.purchaseDate)}
          </button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={`btn-secondary ${big}`} disabled={busy} onClick={() => onAnswer({ kind: "date", date: today })}>
            Today
          </button>
          <button type="button" className={`btn-secondary ${big}`} disabled={busy} onClick={() => onAnswer({ kind: "date", date: yesterday })}>
            Yesterday
          </button>
        </div>
        <button type="button" className={`btn-secondary ${big}`} disabled={busy} onClick={() => setPicking(true)}>
          Pick a day
        </button>
      </>
    );
  else if (q.kind === "purchase")
    body = (
      <>
        {ask("Which purchase is this return from?", "Its reminders stop, and the money goes back to whoever it was for.")}
        {r.purchases.map((p) => (
          // Two things to tap, side by side: the photo opens, the rest picks it.
          <div key={p.id} className="flex items-stretch gap-2">
            {p.pages[0] && <PhotoButton id={p.pages[0].id} of={`the receipt from ${formatDate(p.date)}`} className="min-h-28 w-[min(5.5rem,30%)] rounded-xl" onOpen={() => onView(p.pages[0]!.id)} />}
            <button type="button" className="btn-secondary h-auto min-h-16 min-w-0 flex-1 flex-col items-start justify-center gap-0.5 px-3.5 py-2.5 text-left" disabled={busy} onClick={() => onAnswer({ kind: "purchase", receiptId: p.id })}>
              <span className="tnum block text-body font-medium">
                {formatDate(p.date)} · {money(p.totalCents)}
              </span>
              <span className="line-clamp-2 text-footnote font-normal text-ink-2">{p.items.length ? p.items.join(", ") : (p.merchantName ?? "Unknown store")}</span>
              <span className="text-callout font-medium text-accent">It’s this one</span>
            </button>
          </div>
        ))}
        <button type="button" className={`btn-secondary ${big}`} disabled={busy} onClick={() => setMore(true)}>
          Another purchase
        </button>
        <button type="button" className={`btn-secondary ${big}`} disabled={busy} onClick={() => onAnswer({ kind: "purchase", receiptId: null })}>
          I don’t have that receipt
        </button>
        <PurchasePicker
          open={more}
          onClose={() => setMore(false)}
          returnId={r.id}
          onPick={(receiptId) => {
            setMore(false);
            onAnswer({ kind: "purchase", receiptId });
          }}
        />
      </>
    );
  else
    body = (
      <>
        {ask("What was this for?")}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">
          {r.likely.map((c) => (
            <button key={c.id} type="button" className="btn-secondary h-auto min-h-14 min-w-0 justify-start gap-2 px-2.5 text-left text-callout" disabled={busy} onClick={() => onAnswer({ kind: "category", categoryId: c.id })}>
              <CategoryIcon icon={c.icon} color={c.color} size="sm" />
              <span className="min-w-0 leading-tight">{c.name}</span>
            </button>
          ))}
        </div>
        <button type="button" className={`btn-secondary ${big}`} disabled={busy} onClick={() => setMore(true)}>
          Something else
        </button>
        <Sheet open={more} onClose={() => setMore(false)} title="What was this for?">
          <PickList
            choices={categories}
            label="Search categories"
            onPick={(c) => {
              setMore(false);
              onAnswer({ kind: "category", categoryId: c.id });
            }}
          />
        </Sheet>
      </>
    );

  return (
    <div className="space-y-3 p-4">
      <p className="truncate text-callout text-ink-2">{where}</p>
      {body}
      <div className="-mx-2 flex flex-wrap justify-between gap-x-1 pt-1">
        <button type="button" className="pressable min-h-11 rounded-lg px-2 text-callout font-medium text-accent" disabled={busy} onClick={onUnsure}>
          I’m not sure
        </button>
        {r.canRetake && ["receipt", "total", "date"].includes(q.kind) && <RetakeButton receiptId={r.id} className="pressable flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-callout font-medium text-accent" onSent={onRetaken} />}
        <Link href={`/receipts/${r.id}?edit=1`} data-nav="forward" className="pressable flex min-h-11 items-center rounded-lg px-2 text-callout font-medium text-accent">
          Edit everything
        </Link>
      </div>
    </div>
  );
}
