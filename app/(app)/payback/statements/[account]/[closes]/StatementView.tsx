"use client";

import { Check, ChevronRight, FileText, Loader2, Minus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useOptimistic, useReducer, useRef, useState, useTransition } from "react";
import { FieldRow, sheetInput } from "@/components/Grouped";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";
import { UnsavedFooter, useUnsaved } from "@/components/Unsaved";
import { evenlyWith, keptOf } from "@/lib/bank/statements";
import { useBusy } from "@/lib/client/busy";
import { buzz } from "@/lib/client/haptics";
import { noticeStale } from "@/lib/client/version";
import { centsToInput, formatDate, money, parseMoney, plural } from "@/lib/format";
import type { Kept, MoneyIn, Statement, StatementLine, TripLine } from "@/lib/statements";
import { setNotRepayment } from "../../../actions";
import { keep, otherLines, payStatement, putBack, unpayStatement, type Was } from "../../actions";

const block = "divide-y divide-line overflow-hidden rounded-2xl bg-surface-2";

/** One statement: what's on it, what its holder leaves out, and what's left for whoever pays it back. */
export function StatementView({ accountId, statement: s, file, offer, late, today }: { accountId: string; statement: Statement; /** What the PDF is called. */ file: string; /** Money that came in and is exactly this much. */ offer: MoneyIn | null; /** It closed only just now. */ late: boolean; today: string }) {
  const [saving, start] = useTransition();
  useBusy(saving);
  const [lines, show] = useOptimistic(s.lines, (now, x: { ids: string[]; kept: Kept }) => now.map((l) => (x.ids.includes(l.id) ? { ...l, kept: keptOf(l.cents, x.kept === "all" ? l.cents : x.kept, l.usual) } : l)));
  const [open, setOpen] = useState<{ key: number; line: StatementLine | null; shown: boolean }>({ key: 0, line: null, shown: false });
  // With the charges as they were when it opened, so the list doesn't empty itself while the sheet slides away.
  const [trip, setTrip] = useState<{ key: number; lines: StatementLine[]; shown: boolean }>({ key: 0, lines: [], shown: false });
  const [paying, setPaying] = useState({ key: 0, shown: false });

  const charged = lines.reduce((n, l) => n + l.cents, 0);
  const kept = lines.reduce((n, l) => n + l.kept, 0);
  const back = charged - kept;
  const off = s.paid ? back - s.paid.cents : 0;

  // Saved one after the other, so a second quick tap waits for the first. What's waiting when the page is closed would never go out: it's sent right then.
  const unsaved = useRef(new Map<string, { to: Kept }>());
  useEffect(() => {
    const leave = () => {
      if (unsaved.current.size > 0) navigator.sendBeacon("/api/statements/keep", JSON.stringify([...unsaved.current].map(([id, { to }]) => [id, to])));
    };
    const hidden = () => document.visibilityState === "hidden" && leave();
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);

  const undo = (was: Was) => () => start(async () => void (await putBack(was)));
  const say = (ids: string[], to: Kept, done?: (was: Was) => void) =>
    start(async () => {
      if (!done) buzz("tick");
      show({ ids, kept: to });
      const tap = { to };
      for (const id of ids) unsaved.current.set(id, tap);
      const r = await keep(ids, to);
      for (const id of ids) if (unsaved.current.get(id) === tap) unsaved.current.delete(id);
      if (!r.ok) return void toast({ message: r.error, tone: "error" });
      done?.(r.was);
    });
  const pay = (cents: number, date: string, chargeId: string | null) =>
    start(async () => {
      const r = await payStatement({ accountId, closes: s.closes, cents, date, chargeId });
      if (!r.ok) return void toast({ message: r.error, tone: "error" });
      setPaying((x) => ({ ...x, shown: false }));
      toast({ message: `Paid back ${money(cents)}`, action: { label: "Undo", run: () => void unpayStatement(accountId, s.closes) } });
    });

  return (
    <>
      <section className="card space-y-4 p-4" aria-label="What’s to be paid back">
        <div>
          <p className="text-callout text-ink-2">{s.paid ? `Paid back on ${formatDate(s.paid.date)}` : s.open ? "To be paid back so far" : "To be paid back"}</p>
          <p className="tnum mt-1 text-[min(2.75rem,13vw)] leading-none font-semibold tracking-[-0.03em]">{money(s.paid ? s.paid.cents : back)}</p>
          <p className="mt-2 text-callout text-ink-2">
            {money(charged)} charged{kept !== 0 && `, ${money(kept)} left out`}
            {!s.open && !s.paid && back <= 0 && ". There’s nothing to pay back."}
          </p>
          {off !== 0 && <p className="mt-1 text-callout text-ink-2">{off > 0 ? `${money(off)} of what’s left below wasn’t paid back.` : `That’s ${money(-off)} more than what’s left below.`}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {s.paid ? (
            <button
              type="button"
              className="btn-secondary flex-1"
              disabled={saving}
              onClick={() =>
                start(async () => {
                  const r = await unpayStatement(accountId, s.closes);
                  if (!r.ok) return void toast({ message: r.error, tone: "error" });
                  toast({ message: "Not paid back yet", action: { label: "Undo", run: () => void payStatement(r.was) } });
                })
              }
            >
              Not paid after all
            </button>
          ) : (
            !s.open &&
            back > 0 && (
              <button type="button" className="btn-secondary flex-1" aria-haspopup="dialog" disabled={saving} onClick={() => setPaying((x) => ({ key: x.key + 1, shown: true }))}>
                Mark as paid
              </button>
            )
          )}
          {/* Not while something is still being saved: the PDF has to say what's on the screen. */}
          {!s.open && back > 0 && <GetPdf href={`/api/statements/${accountId}/${s.closes}?total=${back}`} file={file} primary={!s.paid} disabled={saving} />}
        </div>
        {s.open ? <p className="text-footnote text-ink-2">Open until {formatDate(s.closes, "day")}. You can leave things out already.</p> : late && <p className="text-footnote text-ink-2">It closed just now. The bank can take a day or two to send the last charges.</p>}
      </section>

      {offer && <PaidQuestion offer={offer} pending={saving} onYes={() => pay(offer.cents, offer.date, offer.chargeId)} />}

      <section aria-labelledby="g-charges">
        {/* What's left stays in view while going down a long statement. */}
        <div className="sticky top-[calc(env(safe-area-inset-top)+2.75rem)] z-10 -mx-4 flex items-baseline justify-between gap-3 bg-bg/85 px-8 pt-3 pb-2 text-footnote font-semibold text-ink-2 backdrop-blur-xl sm:-mx-6 sm:px-10 [@media(prefers-reduced-transparency:reduce)]:bg-bg">
          <h2 id="g-charges">
            {plural(lines.length, "charge")}
            {lines.length > 0 && <span className="tnum"> · {money(back)}</span>}
          </h2>
          {lines.length > 0 && (
            <button type="button" className="hit shrink-0 font-medium text-accent" aria-haspopup="dialog" onClick={() => setTrip((x) => ({ key: x.key + 1, lines, shown: true }))}>
              Leave out a trip
            </button>
          )}
        </div>
        <div className="card divide-y divide-line overflow-hidden">
          {lines.length === 0 && <p className="px-4 py-3 text-body text-ink-2">Nothing yet</p>}
          {lines.map((l) => (
            <Line key={l.id} l={l} onToggle={() => say([l.id], l.kept !== l.cents ? "all" : l.usual === l.cents ? 0 : null)} onOpen={() => setOpen((x) => ({ key: x.key + 1, line: l, shown: true }))} />
          ))}
        </div>
        {lines.length > 0 && <p className="px-4 pt-1.5 text-footnote text-ink-2">Tap a circle to leave a charge out, or the charge itself to leave out part of it.</p>}
      </section>

      {open.line && (
        <LineSheet
          key={`line-${open.key}`}
          open={open.shown}
          l={open.line}
          onClose={() => setOpen((x) => ({ ...x, shown: false }))}
          onSave={(to) => {
            setOpen((x) => ({ ...x, shown: false }));
            say([open.line!.id], to);
          }}
        />
      )}
      {trip.key > 0 && (
        <TripSheet
          key={`trip-${trip.key}`}
          open={trip.shown}
          accountId={accountId}
          closes={s.closes}
          lines={trip.lines}
          today={today}
          onClose={() => setTrip((x) => ({ ...x, shown: false }))}
          onSave={(ids, what) => {
            setTrip((x) => ({ ...x, shown: false }));
            say(ids, "all", (was) => toast({ message: `Left out ${what}`, action: { label: "Undo", run: undo(was) } }));
          }}
        />
      )}
      {paying.key > 0 && <PaySheet key={`pay-${paying.key}`} open={paying.shown} cents={back} today={today} pending={saving} onClose={() => setPaying((x) => ({ ...x, shown: false }))} onSave={(cents, date) => pay(cents, date, null)} />}
    </>
  );
}

function Line({ l, onToggle, onOpen }: { l: StatementLine; onToggle: () => void; onOpen: () => void }) {
  const out = l.kept === l.cents;
  const some = !out && l.kept !== 0;
  const names = l.others.length > 0 && l.kept === l.usual ? ` for ${new Intl.ListFormat("en-US").format(l.others)}` : "";
  return (
    <div className="flex min-h-14 items-stretch">
      <button type="button" role="checkbox" aria-checked={out ? false : some ? "mixed" : true} aria-label={`${l.store}, ${money(l.cents)}, paid back`} className="pressable flex w-14 shrink-0 items-center justify-center" onClick={onToggle}>
        <span className={`flex size-6 items-center justify-center rounded-full border-2 ${out ? "border-ink-3" : "border-accent bg-accent text-accent-ink"}`}>{!out && (some ? <Minus size={15} strokeWidth={3.5} aria-hidden /> : <Check size={15} strokeWidth={3.5} aria-hidden />)}</span>
      </button>
      <button type="button" aria-haspopup="dialog" className="flex min-w-0 flex-1 items-center gap-2 py-2 pr-3 text-left hover:bg-surface-2 active:bg-surface-2" onClick={onOpen}>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-body ${out ? "text-ink-2" : ""}`}>{l.store}</span>
          <span className="block text-footnote text-ink-2">
            {formatDate(l.date, "day")}
            {l.cents < 0 && " · Refund"}
            {out ? ` · Left out${names}` : some && ` · ${money(l.kept)} left out${names}`}
          </span>
        </span>
        <span className="tnum shrink-0 text-right text-body">
          <span className={`block ${out ? "text-ink-3 line-through" : l.cents < 0 ? "text-good" : ""}`}>{money(out ? l.cents : l.cents - l.kept)}</span>
          {some && <span className="block text-footnote text-ink-2">of {money(l.cents)}</span>}
        </span>
        <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
      </button>
    </div>
  );
}

/** How much of one charge is paid back. */
function LineSheet({ open, l, onClose, onSave }: { open: boolean; l: StatementLine; onClose: () => void; onSave: (kept: Kept) => void }) {
  const id = useId();
  const [how, setHow] = useState<"all" | "part" | "none">(l.kept === 0 ? "all" : l.kept === l.cents ? "none" : "part");
  const [typed, setTyped] = useState(how === "part" ? centsToInput(Math.abs(l.kept)) : "");
  const sign = l.cents < 0 ? -1 : 1;
  const whole = Math.abs(l.cents);
  const left = parseMoney(typed);
  const fits = left !== null && left > 0 && left < whole;
  const between = Array.from({ length: 11 }, (_, i) => i + 2).find((n) => evenlyWith(whole, n) === left);
  const ways = [
    ["all", "All of it is paid back"],
    ["part", "Leave out part of it"],
    ["none", "Leave it out"],
  ] as const;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={l.store}
      description={`${formatDate(l.date, "long")} · ${money(l.cents)}`}
      footer={
        // "All of it" is only said out loud when it wouldn't be otherwise, so a receipt that's split later still counts.
        <button type="button" className="btn-primary h-12 w-full text-body" disabled={how === "part" && !fits} onClick={() => onSave(how === "none" ? "all" : how === "part" ? left! * sign : l.usual === 0 ? null : 0)}>
          Save
        </button>
      }
    >
      <div className="space-y-4">
        <div role="radiogroup" aria-label="How much is paid back" className={block}>
          {ways.map(([key, label]) => (
            <button key={key} type="button" role="radio" aria-checked={how === key} className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left text-body active:bg-line" onClick={() => setHow(key)}>
              <span className="flex-1">{label}</span>
              {how === key && <Check size={20} className="shrink-0 text-accent" aria-hidden />}
            </button>
          ))}
        </div>
        {how === "part" && (
          <div>
            <div className={block}>
              <FieldRow label="Split between" htmlFor={`${id}-people`}>
                <select id={`${id}-people`} className={`${sheetInput} field`} value={between ?? ""} onChange={(e) => e.target.value && setTyped(centsToInput(evenlyWith(whole, Number(e.target.value))))}>
                  <option value="">Not evenly</option>
                  {Array.from({ length: 11 }, (_, i) => i + 2).map((n) => (
                    <option key={n} value={n}>
                      {n} people
                    </option>
                  ))}
                </select>
              </FieldRow>
              <FieldRow label="Left out" htmlFor={`${id}-left`}>
                <input id={`${id}-left`} className={`${sheetInput} tnum max-w-40`} inputMode="decimal" autoComplete="off" placeholder="0.00" value={typed} aria-invalid={(typed !== "" && !fits) || undefined} onChange={(e) => setTyped(e.target.value)} />
              </FieldRow>
            </div>
            <p className="px-4 pt-1.5 text-footnote text-ink-2" role="status">
              {fits ? `${money((whole - left) * sign)} is paid back.` : typed === "" ? "How much of it isn’t theirs to pay?" : `It has to be less than ${money(whole)}.`}
            </p>
          </div>
        )}
        <div className={block}>
          <p className="px-4 py-3 text-callout text-ink-2">
            On the statement: <span className="break-words text-ink select-all">{l.description}</span>
          </p>
          {l.receiptId && (
            <Link href={`/receipts/${l.receiptId}`} data-nav="forward" className="flex min-h-12 items-center gap-3 px-4 text-body active:bg-line">
              <span className="flex-1">Open the receipt</span>
              <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
            </Link>
          )}
        </div>
      </div>
    </Sheet>
  );
}

/** What was bought between two days, on whichever statement it is. All of it is part of the trip until they say otherwise. */
function TripSheet({ open, accountId, closes, lines, today, onClose, onSave }: { open: boolean; accountId: string; closes: string; lines: StatementLine[]; today: string; onClose: () => void; onSave: (ids: string[], what: string) => void }) {
  const id = useId();
  const [from, setFrom] = useState("");
  // The same as the first day until it's picked, so the calendar opens where the trip is.
  const [until, setUntil] = useState<string | null>(null);
  const to = until ?? from;
  const [not, setNot] = useState<readonly string[]>([]);
  const [others, setOthers] = useState<TripLine[] | "failed" | null>(null);
  const [round, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let here = true;
    otherLines(accountId, closes).then(
      (l) => here && setOthers(l),
      (err) => {
        noticeStale(err);
        if (here) setOthers("failed");
      },
    );
    return () => {
      here = false;
    };
  }, [accountId, closes, round]);

  const failed = others === "failed";
  const ready = from !== "" && to !== "" && from <= to;
  const then = ready && others && !failed ? [...lines, ...others].filter((l) => l.date >= from && l.date <= to).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)) : [];
  const choice: TripLine[] = then.filter((l) => l.kept !== l.cents);
  const already = then.length - choice.length;
  const picked = choice.filter((l) => !not.includes(l.id));
  const what = `${plural(picked.length, "charge")}, ${money(picked.reduce((n, l) => n + l.cents - l.kept, 0))}`;
  const { asking, onHold } = useUnsaved(choice.length === picked.length ? "" : picked.map((l) => l.id).join());
  const said = failed
    ? "We couldn’t load your charges. Check your connection."
    : from && to && from > to
      ? "The last day comes before the first."
      : !ready
        ? "What you bought then shows up here."
        : !others
          ? "Looking…"
          : choice.length > 0
            ? `${picked.length} of ${plural(choice.length, "charge")}`
            : already > 0
              ? "Everything from then is left out already."
              : "Nothing was bought on this card then.";
  const save = failed ? (
    <button
      type="button"
      className="btn-secondary h-12 w-full text-body"
      onClick={() => {
        setOthers(null);
        again();
      }}
    >
      Try again
    </button>
  ) : (
    <button
      type="button"
      className="btn-primary min-h-12 w-full py-2 text-body"
      disabled={picked.length === 0}
      onClick={() =>
        onSave(
          picked.map((l) => l.id),
          what,
        )
      }
    >
      {picked.length === 0 || asking ? "Leave them out" : `Leave out ${what}`}
    </button>
  );
  return (
    // Tall, so the days stay put under the calendar when the list comes in.
    <Sheet open={open} onClose={onClose} onHold={onHold} title="Leave out a trip" description="Pick the days, then tap anything that wasn’t part of it." footer={asking ? <UnsavedFooter onDiscard={onClose}>{save}</UnsavedFooter> : save} tall>
      <div className="flex min-h-full flex-col">
        <div className={block}>
          <FieldRow label="First day" htmlFor={`${id}-from`}>
            <input id={`${id}-from`} type="date" max={today} className={`${sheetInput} max-w-48`} value={from} onChange={(e) => setFrom(e.target.value)} />
          </FieldRow>
          <FieldRow label="Last day" htmlFor={`${id}-to`}>
            <input id={`${id}-to`} type="date" min={from || undefined} className={`${sheetInput} max-w-48`} value={to} onChange={(e) => setUntil(e.target.value)} />
          </FieldRow>
        </div>
        <div className={choice.length > 0 ? "flex items-baseline justify-between gap-3 px-4 pt-4 pb-2 text-footnote font-semibold text-ink-2" : "flex flex-1 items-center justify-center px-6 text-center text-callout text-ink-2"}>
          <p role="status">{said}</p>
          {choice.length > 1 && (
            <button type="button" className="hit shrink-0 font-medium text-accent" onClick={() => setNot(picked.length === choice.length ? choice.map((l) => l.id) : [])}>
              {picked.length === choice.length ? "Select none" : "Select all"}
            </button>
          )}
        </div>
        {choice.length > 0 && (
          <div role="group" aria-label="What you bought" className={block}>
            {choice.map((l) => {
              const on = !not.includes(l.id);
              return (
                <button
                  key={l.id}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left active:bg-line"
                  onClick={() => {
                    buzz("tick");
                    setNot(on ? [...not, l.id] : not.filter((x) => x !== l.id));
                  }}
                >
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-body ${on ? "" : "text-ink-2"}`}>{l.store}</span>
                    <span className="block text-footnote text-ink-2">
                      {formatDate(l.date, "day")}
                      {l.cents < 0 && " · Refund"}
                      {l.other && ` · On the ${formatDate(l.other.closes, "day")} statement${l.other.paid ? ", paid back already" : ""}`}
                    </span>
                  </span>
                  <span className="tnum shrink-0 text-right text-body">
                    <span className={`block ${on ? "" : "text-ink-3"}`}>{money(l.cents - l.kept)}</span>
                    {l.kept !== 0 && <span className="block text-footnote text-ink-2">of {money(l.cents)}</span>}
                  </span>
                  <Check size={20} className={`shrink-0 text-accent ${on ? "" : "invisible"}`} aria-hidden />
                </button>
              );
            })}
          </div>
        )}
        {choice.length > 0 && already > 0 && <p className="px-4 pt-1.5 text-footnote text-ink-2">{already === 1 ? "1 other charge from then is" : `${already} other charges from then are`} left out already.</p>}
      </div>
    </Sheet>
  );
}

function PaySheet({ open, cents, today, pending, onClose, onSave }: { open: boolean; cents: number; today: string; pending: boolean; onClose: () => void; onSave: (cents: number, date: string) => void }) {
  const id = useId();
  const [amount, setAmount] = useState(centsToInput(Math.max(0, cents)));
  const [date, setDate] = useState(today);
  const paid = parseMoney(amount);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Mark as paid"
      description="This only writes it down for you."
      footer={
        <button type="button" className="btn-primary h-12 w-full text-body" disabled={pending || !paid || paid <= 0 || !date} onClick={() => onSave(paid!, date)}>
          {pending && <Loader2 size={18} className="animate-spin" aria-hidden />} Save
        </button>
      }
    >
      <div className={block}>
        <FieldRow label="Amount" htmlFor={`${id}-amount`}>
          <input id={`${id}-amount`} className={`${sheetInput} tnum max-w-40`} inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} aria-invalid={(amount !== "" && !paid) || undefined} onChange={(e) => setAmount(e.target.value)} />
        </FieldRow>
        <FieldRow label="Date" htmlFor={`${id}-date`}>
          <input id={`${id}-date`} type="date" max={today} className={`${sheetInput} max-w-48`} value={date} onChange={(e) => setDate(e.target.value)} />
        </FieldRow>
      </div>
    </Sheet>
  );
}

/** Money that came in and is exactly what this statement comes to. Nothing counts until they say so. */
function PaidQuestion({ offer: o, pending, onYes }: { offer: MoneyIn; pending: boolean; onYes: () => void }) {
  const [, start] = useTransition();
  return (
    <section className="card space-y-3 p-4" aria-label="Was this paid back?">
      <div>
        <h2 className="text-headline">Was this paid back already?</h2>
        <p className="mt-1 text-callout break-words text-ink-2">
          {money(o.cents)} came in on {formatDate(o.date)}: {o.description}
        </p>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-secondary flex-1"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await setNotRepayment(o.chargeId, true);
              if (!r.ok) return void toast({ message: r.error, tone: "error" });
              toast({ message: "Left alone", action: { label: "Undo", run: () => void setNotRepayment(o.chargeId, false) } });
            })
          }
        >
          No
        </button>
        <button type="button" className="btn-primary flex-1" disabled={pending} onClick={onYes}>
          Yes
        </button>
      </div>
    </section>
  );
}

/** The PDF: into the phone's share sheet, to pass on however they like, or saved on a computer. */
function GetPdf({ href, file, primary, disabled }: { href: string; file: string; primary: boolean; disabled: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const save = () => {
    const a = document.createElement("a");
    a.href = href;
    a.download = file;
    a.click();
  };
  const get = () =>
    start(async () => {
      const res = await fetch(href).catch(() => null);
      if (res?.status === 409) {
        router.refresh();
        return void toast({ message: "This statement just changed. Look it over, then try again.", tone: "error" });
      }
      if (!res?.ok) return void toast({ message: "Couldn’t make the PDF. Try again.", tone: "error" });
      const pdf = new File([await res.blob()], file, { type: "application/pdf" });
      if (!matchMedia("(pointer: coarse)").matches || !navigator.canShare?.({ files: [pdf] })) return save();
      try {
        await navigator.share({ files: [pdf] });
      } catch (e) {
        // Closing the share sheet isn't a problem.
        if (e instanceof DOMException && e.name === "AbortError") return;
        // It took so long that the phone no longer counts it as a tap: one more.
        toast({ message: "The PDF is ready", action: { label: "Share", run: () => void navigator.share({ files: [pdf] }).catch(() => {}) } });
      }
    });
  return (
    <button type="button" className={`${primary ? "btn-primary" : "btn-secondary"} flex-1`} disabled={disabled || busy} onClick={get}>
      {busy ? <Loader2 size={17} className="animate-spin" aria-hidden /> : <FileText size={17} aria-hidden />} Get PDF
    </button>
  );
}
