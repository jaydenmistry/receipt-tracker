"use client";

import { BellOff, Camera, Check, ChevronRight, FilePlus2, Loader2, type LucideIcon, Search, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useId, useState, useTransition } from "react";
import { FieldRow, Row, sheetInput } from "@/components/Grouped";
import { PickList } from "@/components/PickList";
import { Sheet } from "@/components/Sheet";
import { SwitchField } from "@/components/Switch";
import { toast } from "@/components/Toaster";
import type { ChargeView, View } from "@/lib/bank";
import { formatDate, formatMonth, money, plural } from "@/lib/format";
import type { PersonOption } from "@/lib/split";
import { called, choices, coversOn, coverText, evenParts, nameOf, sameWho, someoneOwes, willOwe } from "@/lib/split/choices";
import { userWho, type Who } from "@/lib/split/shares";
import { choicesFor, confirmMatch, createFromCharge, type Draft, draftFor, ignoreCharge, pickReceipt, refuseMatch, restoreCharges, type Result } from "./actions";

interface Option {
  id: string;
  name: string;
}
type Category = Option & { depth: 0 | 1 };

/** Money back reads as a plus: "+$21.99". */
const amount = (cents: number) => (cents < 0 ? `+${money(-cents)}` : money(cents));
const KIND = { purchase: null, refund: "Refund", transfer: "Payment or transfer", fee: "Fee", income: "Money in" } as const;

/** Charges by month. Tapping one opens what can be done about it. */
export function ChargeList({ view, charges, editable, showAccount, year, categories, people, me }: { view: View; charges: ChargeView[]; editable: boolean; showAccount: boolean; year: string; categories: Category[]; people: PersonOption[]; me: string }) {
  // Kept while the sheet closes, so its content doesn't vanish on the way out.
  const [sheet, setSheet] = useState<{ charge: ChargeView; open: boolean; key: number } | null>(null);
  const day = (iso: string | null) => formatDate(iso).replace(`, ${year}`, "");
  const months: { month: string; rows: ChargeView[] }[] = [];
  for (const c of charges) {
    const month = c.date.slice(0, 7);
    if (months.at(-1)?.month === month) months.at(-1)!.rows.push(c);
    else months.push({ month, rows: [c] });
  }
  return (
    <>
      {months.map(({ month, rows }) => (
        <section key={month} aria-labelledby={`m-${month}`}>
          <h2 id={`m-${month}`} className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">
            {formatMonth(month)}
          </h2>
          <ul className="card divide-y divide-line overflow-hidden">
            {rows.map((c) => (
              <li key={c.id}>
                {view === "check" && c.receipt ? (
                  <Suggestion c={c} day={day} editable={editable} showAccount={showAccount} />
                ) : (
                  <ChargeRow c={c} view={view} day={day} showAccount={showAccount} onOpen={editable ? () => setSheet({ charge: c, open: true, key: (sheet?.key ?? 0) + 1 }) : undefined} />
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {sheet && <ChargeSheet key={sheet.key} charge={sheet.charge} open={sheet.open} onClose={() => setSheet((s) => s && { ...s, open: false })} day={day} categories={categories} people={people} me={me} />}
    </>
  );
}

function ChargeRow({ c, view, day, showAccount, onOpen }: { c: ChargeView; view: View; day: (iso: string) => string; showAccount: boolean; onOpen?: () => void }) {
  const detail =
    view === "matched" && c.back
      ? c.back === "private"
        ? "Refund for a private return"
        : `Refund for ${c.back.title}`
      : view === "matched"
      ? c.receipt
        ? c.part
          ? `Part of ${money(c.receipt.cents)}`
          : null
        : "Matched to a private receipt"
      : view === "aside"
        ? c.ignored
          ? "Ignored"
          : KIND[c.kind]
        : KIND[c.kind];
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
        <span className="min-w-0 flex-[1_1_7rem]">
          <span className="block truncate text-body">{view === "matched" && c.receipt?.store ? c.receipt.store : c.store}</span>
          <span className="block truncate text-footnote text-ink-2">{[day(c.date), showAccount && c.account, detail].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="tnum shrink-0 text-body text-ink-2">{amount(c.cents)}</span>
      </span>
      {onOpen && <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />}
    </>
  );
  const row = "flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left";
  return onOpen ? (
    <button type="button" aria-haspopup="dialog" onClick={onOpen} className={`${row} hover:bg-surface-2 active:bg-surface-2`}>
      {body}
    </button>
  ) : (
    <div className={row}>{body}</div>
  );
}

/** A charge and the receipt it might be, side by side, with one question. */
function Suggestion({ c, day, editable, showAccount }: { c: ChargeView; day: (iso: string | null) => string; editable: boolean; showAccount: boolean }) {
  const [pending, start] = useTransition();
  const r = c.receipt!;
  const extra = c.cents - (r.cents ?? 0);
  const why = c.part ? "Charged in parts?" : extra > 0 ? `${money(extra)} more than the receipt. A tip?` : "Same purchase?";
  const act = (job: () => Promise<Result>, done: string) =>
    start(async () => {
      const res = await job();
      if (!res.ok) toast({ message: res.error, tone: "error" });
      else toast({ message: done, action: done === "Matched" ? { label: "Undo", run: async () => void (await refuseMatch(c.id, r.id, true)) } : undefined });
    });
  const line = "flex flex-wrap items-baseline justify-between gap-x-3";
  return (
    <div className="space-y-2.5 px-4 py-3">
      <dl className="space-y-1">
        <div className={line}>
          <dt className="min-w-0 flex-[1_1_7rem]">
            <span className="block truncate text-body">{c.description}</span>
            <span className="block text-footnote text-ink-2">Charged {[day(c.date), showAccount && c.account].filter(Boolean).join(" · ")}</span>
          </dt>
          <dd className="tnum text-body">{amount(c.cents)}</dd>
        </div>
        <div className={line}>
          <dt className="min-w-0 flex-[1_1_7rem]">
            <Link href={`/receipts/${r.id}`} data-nav="forward" className="hit block truncate text-body text-accent">
              {r.store ?? "Unknown store"}
            </Link>
            <span className="block text-footnote text-ink-2">Receipt from {day(r.date)}</span>
          </dt>
          <dd className="tnum text-body">{amount(r.cents ?? 0)}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-callout font-medium">{why}</p>
        {editable && (
          <span className="ml-auto flex gap-2">
            <button type="button" className="btn-secondary" disabled={pending} onClick={() => act(() => refuseMatch(c.id, r.id), "Kept apart")}>
              <X size={16} aria-hidden /> No
            </button>
            <button type="button" className="btn-primary" disabled={pending} onClick={() => act(() => confirmMatch(c.id), "Matched")}>
              {pending ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />} Yes
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

/** `said`: who they picked it to be for. Nothing yet: how it starts. */
type New = Draft & { date: string; said: Who[] | null; coverSaid: boolean | null };
type Step = "menu" | { find: Awaited<ReturnType<typeof choicesFor>> } | { create: New };

function ChargeSheet({ charge: c, open, onClose, day, categories, people, me }: { charge: ChargeView; open: boolean; onClose: () => void; day: (iso: string | null) => string; categories: Category[]; people: PersonOption[]; me: string }) {
  const id = useId();
  const [step, setStep] = useState<Step>("menu");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const matched = c.state === "auto" || c.state === "confirmed" || c.back !== null;
  const aside = c.ignored || (c.kind !== "purchase" && c.kind !== "refund");
  const fine = `${day(c.date)} · ${c.account} · ${amount(c.cents)}`;

  const go = (load: () => Promise<Step>) =>
    start(async () => {
      setError(null);
      try {
        setStep(await load());
      } catch {
        setError("Couldn't load that. Try again.");
      }
    });
  const run = <T,>(job: () => Promise<Result<T>>, done: (r: { ok: true } & T) => void) =>
    start(async () => {
      setError(null);
      const r = await job();
      if (!r.ok) return setError(r.error);
      onClose();
      done(r);
    });
  const ignore = (always: boolean) =>
    run(
      () => ignoreCharge(c.id, always),
      ({ ids }) => toast({ message: always ? `Ignoring ${c.store}${ids.length > 1 ? ` (${plural(ids.length, "charge")})` : ""}` : "Ignored", action: { label: "Undo", run: async () => void (await restoreCharges(ids)) } }),
    );

  const create = typeof step === "object" && "create" in step ? step.create : null;
  const find = typeof step === "object" && "find" in step ? step.find : null;
  const everyone = choices(people, userWho(me));
  const forWho = create ? (create.said ?? (create.private ? [create.alone] : create.start)) : [];
  const chosen = everyone.find((x) => sameWho(x.who, forWho));
  const cover = create ? coversOn(forWho, people, create.alone, create.cover)[0] : undefined;
  const covered = cover !== undefined && (create?.coverSaid ?? !create?.private);
  const holder = create?.paidBy ? userWho(create.paidBy.id) : null;
  const owes = holder !== null && someoneOwes(evenParts(forWho, covered && cover), people, holder);
  const edit = (patch: Partial<New>) => create && setStep({ create: { ...create, ...patch } });
  const back = (
    <button type="button" className="btn-secondary h-12 flex-1" onClick={() => (setStep("menu"), setError(null))}>
      Back
    </button>
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={create ? "Create receipt" : find ? "Which receipt?" : c.store}
      description={create || find ? `${c.store} · ${fine}` : fine}
      footer={
        create ? (
          <div className="flex gap-2">
            {back}
            <button type="submit" form={`${id}-form`} className="btn-primary h-12 flex-1 text-body" disabled={pending || !create.store.trim() || !create.categoryId}>
              {pending && <Loader2 size={16} className="animate-spin" aria-hidden />} Save
            </button>
          </div>
        ) : find ? (
          <div className="flex">{back}</div>
        ) : undefined
      }
    >
      {step === "menu" && (
        <div className="space-y-4">
          <p className="rounded-2xl bg-surface-2 px-4 py-3 text-callout text-ink-2">
            On the statement: <span className="text-ink select-all">{c.description}</span>
          </p>
          {matched ? (
            <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
              {c.back && (c.back === "private" ? <p className="px-4 py-3 text-callout text-ink-2">It’s the refund for a return someone keeps private.</p> : <Action icon={ChevronRight} label={`Open ${c.back.title}`} detail="It’s the refund for this return" href={`/returns/${c.back.id}`} />)}
              {c.back && !c.receipt ? null : c.receipt ? (
                <>
                  <Action icon={ChevronRight} label={`Open ${c.receipt.store ?? "receipt"}`} href={`/receipts/${c.receipt.id}`} />
                  <Action icon={X} label="Not the same purchase" disabled={pending} onClick={() => run(() => refuseMatch(c.id, c.receipt!.id), () => toast({ message: "Kept apart", action: { label: "Undo", run: async () => void (await pickReceipt(c.id, c.receipt!.id)) } }))} />
                </>
              ) : (
                <p className="px-4 py-3 text-callout text-ink-2">It belongs to a receipt someone keeps private.</p>
              )}
            </div>
          ) : aside ? (
            <div className="overflow-hidden rounded-2xl bg-surface-2">
              <Action icon={Undo2} label={c.ignored ? "Stop ignoring it" : "This needs a receipt"} disabled={pending} onClick={() => run(() => restoreCharges([c.id]), () => toast({ message: "Moved to No receipt" }))} />
            </div>
          ) : (
            <>
              <Link href={`/scan?charge=${c.id}`} data-nav="forward" className="btn-primary h-12 w-full text-body">
                <Camera size={18} aria-hidden /> Add photo
              </Link>
              <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
                <Action icon={FilePlus2} label="Create receipt without a photo" disabled={pending} onClick={() => go(async () => ({ create: { ...(await draftFor(c.id)), date: c.date, said: null, coverSaid: null } }))} />
                <Action icon={Search} label="It’s one I already have" disabled={pending} onClick={() => go(async () => ({ find: await choicesFor(c.id) }))} />
              </div>
              <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
                <Action icon={BellOff} label="Ignore this charge" disabled={pending} onClick={() => ignore(false)} />
                <Action icon={BellOff} label={`Always ignore ${c.store}`} detail={`On ${c.account}, now and later`} disabled={pending} onClick={() => ignore(true)} />
              </div>
            </>
          )}
        </div>
      )}
      {find && (
        <PickList
          label="Search receipts"
          disabled={pending}
          choices={find.map((x) => ({ id: x.id, name: x.store ?? "Unknown store", detail: `${day(x.date)} · ${amount(x.cents ?? 0)}` }))}
          onPick={(p) => run(() => pickReceipt(c.id, p.id), () => toast({ message: `Matched to ${p.name}`, action: { label: "Undo", run: async () => void (await refuseMatch(c.id, p.id, true)) } }))}
        />
      )}
      {create && (
        <form
          id={`${id}-form`}
          onSubmit={(e) => {
            e.preventDefault();
            const { store, date, categoryId } = create;
            if (!categoryId) return;
            run(
              () => createFromCharge(c.id, { store, date, categoryId, forWho, coveredBy: covered ? cover.by : [], said: create.said !== null || create.coverSaid !== null, private: create.private }),
              () => toast({ message: `Added ${store.trim()}` }),
            );
          }}
          className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2"
        >
          <FieldRow label="Store" htmlFor={`${id}-store`}>
            <input id={`${id}-store`} className={sheetInput} value={create.store} maxLength={100} onChange={(e) => edit({ store: e.target.value })} />
          </FieldRow>
          <Row label="Total">
            <span className="tnum">{amount(c.cents)}</span>
          </Row>
          <FieldRow label="Date" htmlFor={`${id}-date`}>
            <input id={`${id}-date`} type="date" required className={sheetInput} value={create.date} onChange={(e) => edit({ date: e.target.value })} />
          </FieldRow>
          <FieldRow label="Category" htmlFor={`${id}-cat`}>
            <select id={`${id}-cat`} className={`${sheetInput} field`} value={create.categoryId ?? ""} onChange={(e) => edit({ categoryId: e.target.value || null })}>
              <option value="">Choose</option>
              {categories.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.depth ? `\u00a0\u00a0${x.name}` : x.name}
                </option>
              ))}
            </select>
          </FieldRow>
          {people.length > 1 && (
            <FieldRow label="For" htmlFor={`${id}-owner`}>
              <select id={`${id}-owner`} className={`${sheetInput} field`} value={chosen?.key ?? ""} onChange={(e) => edit({ said: everyone.find((x) => x.key === e.target.value)?.who ?? null })}>
                {everyone.map((x) => (
                  <option key={x.key} value={x.key}>
                    {nameOf(x)}
                  </option>
                ))}
              </select>
            </FieldRow>
          )}
          {cover && <SwitchField label={coverText(cover, everyone, userWho(me), cover.of.length === forWho.length)} checked={covered} onChange={(on) => edit({ coverSaid: on })} />}
          {create.paidBy && chosen && owes && (
            <p className="px-4 py-2.5 text-footnote text-ink-2">
              {willOwe(called(everyone, covered ? cover.by : chosen.who, nameOf), chosen.kind === "everyone", create.paidBy.id === me ? "you" : create.paidBy.name, amount(c.cents))} It’s {create.paidBy.id === me ? "your" : `${create.paidBy.name}’s`} card.
            </p>
          )}
          <SwitchField label="Private" detail="Only you and who it’s for see it" checked={create.private} onChange={(on) => edit({ private: on })} />
        </form>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad">
          {error}
        </p>
      )}
    </Sheet>
  );
}

function Action({ icon: Icon, label, detail, href, disabled, onClick }: { icon: LucideIcon; label: string; detail?: string; href?: string; disabled?: boolean; onClick?: () => void }) {
  const row = "flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left text-body active:bg-line disabled:opacity-60";
  const body = (
    <>
      <Icon size={18} className="shrink-0 text-accent" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block">{label}</span>
        {detail && <span className="block text-footnote text-ink-2">{detail}</span>}
      </span>
    </>
  );
  return href ? (
    <Link href={href} data-nav="forward" className={row}>
      {body}
    </Link>
  ) : (
    <button type="button" className={row} disabled={disabled} onClick={onClick}>
      {body}
    </button>
  );
}
