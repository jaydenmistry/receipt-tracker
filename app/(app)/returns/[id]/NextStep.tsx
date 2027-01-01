"use client";

import { Check, ExternalLink, Loader2 } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { GetPdf } from "@/components/GetPdf";
import { FieldRow, sheetInput } from "@/components/Grouped";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";
import { buzz } from "@/lib/client/haptics";
import { centsToInput, formatDate, money, parseMoney, plural, relativeDays } from "@/lib/format";
import type { ReturnView } from "@/lib/send-backs";
import { linksFor } from "@/lib/send-backs/links";
import { ASK_AFTER } from "@/lib/send-backs/logic";
import { chargeIsFine, chooseWhich, endReturn, refundCame, refundIs, refundIsnt, reopen, type Result, waitMore } from "../actions";
import { DropOffButton } from "../DropOffButton";
import type { ToDrop } from "../DropOffSheet";

const big = "btn-primary h-12 w-full text-body";
/** For a call that never got an answer. Going to another page comes back as an error as well, and isn't one. */
export const offline = (err: unknown) => {
  unstable_rethrow(err);
  return { ok: false as const, error: "No connection. Try again when you’re online." };
};

/** Saves something, says so, and can take it back. */
export function useSaving() {
  const [pending, start] = useTransition();
  const run = (job: () => Promise<Result>, said?: string, undo?: () => Promise<Result>) =>
    start(async () => {
      const r = await job().catch(offline);
      if (!r.ok) {
        buzz("wrong");
        return void toast({ message: r.error, tone: "error" });
      }
      if (said) toast({ message: said, ...(undo ? { action: { label: "Undo", run: () => void undo().then((u) => !u.ok && toast({ message: u.error, tone: "error" })) } } : {}) });
    });
  return { pending, run };
}

function Ask({ tone, title, children, text }: { tone: "warn" | "accent"; title: string; text?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={`space-y-3.5 rounded-[var(--radius-card)] p-4 ${tone === "warn" ? "bg-warn-soft" : "bg-accent-soft"}`}>
      <div>
        <h2 className="text-title text-balance">{title}</h2>
        {text && <p className="mt-1 text-callout text-ink-2">{text}</p>}
      </div>
      {children}
    </section>
  );
}

const Out = ({ href, className, children }: { href: string; className: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className={className}>
    {children} <ExternalLink size={16} aria-hidden />
  </a>
);

/** The one thing to do about a return now, or that there's nothing to do. */
export function NextStep({ x, items, file, userId, today, yesterday }: { x: ReturnView; /** Everything that still has to go: this one may not have gone alone. */ items: ToDrop[]; /** What the proof is called. */ file: string; userId: string; today: string; yesterday: string }) {
  const { pending, run } = useSaving();
  const [sheet, setSheet] = useState({ key: 0, open: false });
  const store = x.store ?? "the store";
  const Store = x.store ?? "The store";
  const links = linksFor(x.store);
  const undo = () => reopen(x.id);
  const amount = x.expectedCents ? money(x.expectedCents) : null;
  const waited = x.droppedOn ? relativeDays(x.droppedOn, today) : 0;

  const came = () => {
    // Nobody has said how much it should be: this is the time to.
    if (!x.expectedCents) return setSheet((s) => ({ key: s.key + 1, open: true }));
    buzz("done");
    run(() => refundCame(x.id, centsToInput(x.expectedCents), today), `${amount} is back`, undo);
  };
  const another = (label: string) => (
    <button type="button" className="hit text-callout font-medium text-accent" disabled={pending} onClick={() => setSheet((s) => ({ key: s.key + 1, open: true }))}>
      {label}
    </button>
  );
  const money_ = sheet.key > 0 && <RefundSheet key={sheet.key} id={x.id} expected={x.expectedCents} today={today} open={sheet.open} onClose={() => setSheet((s) => ({ ...s, open: false }))} />;
  const found = x.maybe.length > 0 && (
    <Ask tone="accent" title={x.maybe.length > 1 ? "Is one of these the refund?" : "Is this the refund?"} text={x.expectedCents ? `${Store} gave this back. It should be ${amount}.` : `${Store} gave this back after it was dropped off.`}>
      <div className="space-y-2">
        {x.maybe.map((y) => (
          <button key={y.id} type="button" className="btn-secondary h-auto min-h-14 w-full justify-between gap-3 px-4 py-2 text-left" disabled={pending} onClick={() => (buzz("done"), run(() => refundIs(x.id, y.id), `${money(y.cents)} is back`, undo))}>
            <span className="min-w-0">
              <span className="tnum block text-body font-medium">{money(y.cents)}</span>
              <span className="block text-footnote font-normal text-ink-2">
                {formatDate(y.date, "day")} · {y.on}
              </span>
            </span>
            <span className="shrink-0 text-accent">{x.maybe.length > 1 ? "It’s this one" : "Yes"}</span>
          </button>
        ))}
        <button type="button" className="btn-ghost w-full text-accent" disabled={pending} onClick={() => run(() => refundIsnt(x.id, x.maybe.map((y) => y.id)), "OK. We keep looking.")}>
          No, that’s for something else
        </button>
      </div>
    </Ask>
  );

  if (x.asks === "again" && x.again)
    return (
      <Ask tone="warn" title={`${Store} charged ${money(x.again.cents)} again`} text={`On ${formatDate(x.again.date, "day")}, on ${x.again.on}. That may be something new, or they took the refund back because it never reached them.`}>
        <button type="button" className={big} disabled={pending} onClick={() => run(() => reopen(x.id), "It’s waiting for its refund again")}>
          {pending && <Loader2 size={17} className="animate-spin" aria-hidden />} They took it back
        </button>
        <button type="button" className="btn-secondary h-12 w-full" disabled={pending} onClick={() => run(() => chargeIsFine(x.id), "Thanks. We won’t ask about that one again.")}>
          It’s for something else
        </button>
      </Ask>
    );

  if (x.stage === "done") return null;

  if (x.asks === "which") return <Which x={x} />;

  if (x.stage === "to_drop") {
    const buttons = (
      <div className="space-y-1">
        <DropOffButton items={items} chosen={[x.id]} userId={userId} today={today} yesterday={yesterday} className={big}>
          I dropped it off
        </DropOffButton>
        <button type="button" className="btn-ghost w-full text-accent" disabled={pending} onClick={() => run(() => endReturn(x.id, "kept"), "Kept. No more reminders about it.", undo)}>
          We’re keeping it
        </button>
      </div>
    );
    return x.asks === "overdue" ? (
      <Ask tone="warn" title="Did it go back?" text={`The last day was ${formatDate(x.sendBy, "day")}. Some stores still take things a few days later.`}>
        {buttons}
      </Ask>
    ) : (
      buttons
    );
  }

  // Something came in: that's the question now, not whether it's late.
  if (x.asks === "found" && found) return found;

  if (x.asks === "late")
    return (
      <>
        {found}
        <Ask
          tone="warn"
          title={x.contactedOn ? `Has ${store} paid ${amount ?? "you"}?` : `Time to ask ${store} for it`}
          text={x.contactedOn ? `You asked on ${formatDate(x.contactedOn, "day")}. It went back ${plural(waited, "day")} ago.` : `It went back ${plural(waited, "day")} ago.${links ? " Amazon says a refund can take up to 30." : " By now a refund should be here."}`}
        >
          <GetPdf href={`/api/returns/${x.id}/proof`} file={file} label="Get your proof" className={big} />
          {links && (
            <Out href={links.contact} className="btn-secondary h-12 w-full">
              Contact {store}
            </Out>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary h-auto min-h-12 py-2" disabled={pending} onClick={() => run(() => waitMore(x.id, true), "We’ll ask again in a week")}>
              I’ve asked them
            </button>
            <button type="button" className="btn-secondary h-auto min-h-12 py-2" disabled={pending} onClick={came}>
              It’s here
            </button>
          </div>
        </Ask>
        {money_}
      </>
    );

  if (x.asks === "ask")
    return (
      <>
        {found}
        <Ask tone="accent" title="Has the refund come?" text={`${amount ? `${amount} from ${store}` : `From ${store}`}. It went back ${plural(waited, "day")} ago.`}>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-primary h-12 text-body" disabled={pending} onClick={came}>
              {pending ? <Loader2 size={17} className="animate-spin" aria-hidden /> : <Check size={18} aria-hidden />} Yes
            </button>
            <button type="button" className="btn-secondary h-12 text-body" disabled={pending} onClick={() => run(() => waitMore(x.id, false), "OK. We’ll ask again later.")}>
              Not yet
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            {links && (
              <Out href={links.orders} className="hit inline-flex items-center gap-1.5 text-callout font-medium text-accent">
                Look on {store}
              </Out>
            )}
            {amount && another("It’s another amount")}
          </div>
        </Ask>
        {money_}
      </>
    );

  const next = x.quietUntil && x.quietUntil > today ? x.quietUntil : new Date(Date.parse(`${x.droppedOn}T00:00:00Z`) + ASK_AFTER * 86_400_000).toISOString().slice(0, 10);
  return (
    <>
      {found}
      <div className="space-y-2">
        <button type="button" className="btn-secondary h-12 w-full text-body" disabled={pending} onClick={came}>
          {pending ? <Loader2 size={17} className="animate-spin" aria-hidden /> : <Check size={18} aria-hidden />} The refund is here
        </button>
        <p className="px-4 text-center text-footnote text-ink-2">
          Nothing to do for now. If it isn’t here by {formatDate(next, "day")}, we ask.
          {links && (
            <>
              {" "}
              <Out href={links.orders} className="inline-flex items-center gap-1 font-medium text-accent">
                Look on {store}
              </Out>
            </>
          )}
        </p>
      </div>
      {money_}
    </>
  );
}

/** A drop-off receipt, and several returns it could be for. */
function Which({ x }: { x: ReturnView }) {
  const { pending, run } = useSaving();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  return (
    <Ask tone="accent" title="Which return is this receipt for?" text="It can be for more than one.">
      <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">
        {x.which.map((y) => (
          <label key={y.id} className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 select-none active:bg-surface-2">
            <input
              type="checkbox"
              className="peer sr-only"
              checked={picked.has(y.id)}
              onChange={(e) => {
                buzz("tick");
                const now = new Set(picked);
                if (e.target.checked) now.add(y.id);
                else now.delete(y.id);
                setPicked(now);
              }}
            />
            <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-ink-3/60 text-transparent peer-checked:border-accent peer-checked:bg-accent peer-checked:text-accent-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
              <Check size={15} strokeWidth={3} />
            </span>
            {y.thumbId && <img src={`/api/files/${y.thumbId}/thumb`} alt="" className="h-11 w-9 shrink-0 rounded-md border border-line object-cover object-top" />}
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-body">{y.title}</span>
              {y.sendBy && <span className="block text-footnote text-ink-2">by {formatDate(y.sendBy, "day")}</span>}
            </span>
          </label>
        ))}
      </div>
      <button type="button" className={big} disabled={pending || picked.size === 0} onClick={() => (buzz("done"), run(() => chooseWhich(x.id, [...picked]), "Dropped off"))}>
        {pending && <Loader2 size={17} className="animate-spin" aria-hidden />} Save
      </button>
      <button type="button" className="btn-ghost w-full text-accent" disabled={pending} onClick={() => run(() => chooseWhich(x.id, []))}>
        It’s for something else
      </button>
    </Ask>
  );
}

/** How much came back, and when. */
function RefundSheet({ id, expected, today, open, onClose }: { id: string; expected: number | null; today: string; open: boolean; onClose: () => void }) {
  const field = useId();
  const { pending, run } = useSaving();
  const [amount, setAmount] = useState(centsToInput(expected));
  const [on, setOn] = useState(today);
  const cents = parseMoney(amount);
  const bad = amount.trim() !== "" && (cents === null || cents <= 0);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="How much came back?"
      description="Don’t know? Leave it empty."
      footer={
        <button type="submit" form={`${field}-form`} className={big} disabled={pending || bad || !on}>
          {pending && <Loader2 size={17} className="animate-spin" aria-hidden />} Save
        </button>
      }
    >
      <form
        id={`${field}-form`}
        className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2"
        onSubmit={(e) => {
          e.preventDefault();
          buzz("done");
          onClose();
          run(() => refundCame(id, amount, on), cents ? `${money(cents)} is back` : "The refund is here", () => reopen(id));
        }}
      >
        <FieldRow label="Amount" htmlFor={`${field}-amount`}>
          <input id={`${field}-amount`} className={`${sheetInput} tnum`} inputMode="decimal" autoComplete="off" placeholder="0.00" aria-invalid={bad || undefined} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </FieldRow>
        <FieldRow label="Day" htmlFor={`${field}-on`}>
          <input id={`${field}-on`} type="date" className={sheetInput} max={today} required value={on} onChange={(e) => setOn(e.target.value)} />
        </FieldRow>
      </form>
    </Sheet>
  );
}
