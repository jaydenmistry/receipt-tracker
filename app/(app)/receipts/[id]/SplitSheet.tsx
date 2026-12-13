"use client";

import { Check, Loader2, Plus } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { Avatar } from "@/components/Badges";
import { FieldRow, sheetInput, Switch } from "@/components/Grouped";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";
import { centsToInput, money, parseMoney } from "@/lib/format";
import type { PersonOption } from "@/lib/split";
import { isContact, lineWeight, shareOut, type SplitMode, userWho, type Who } from "@/lib/split/shares";
import { addContact, setSplit } from "../../payback/actions";

/** Who a receipt is for right now, as the server worked it out. */
export interface SplitView {
  payer: Who;
  /** Someone said who paid, rather than it being assumed. */
  payerKnown: boolean;
  /** Whoever's card it is, if nobody said who paid. */
  suggestedPayer: Who;
  mode: SplitMode;
  people: { who: Who; cents: number | null }[];
  shares: { who: Who; cents: number }[];
  off: boolean;
  /** Everyone who can be picked, and everyone on it already. */
  everyone: PersonOption[];
}

export interface SplitItem {
  id: string;
  name: string;
  cents: number;
  who: Who[];
}

const MODES: { mode: SplitMode; label: string }[] = [
  { mode: "even", label: "Evenly" },
  { mode: "amount", label: "Amounts" },
  { mode: "item", label: "Items" },
];

/** Who paid, who it's for, and how it's divided. Mount with a fresh key each time it opens. */
export function SplitSheet({ open, onClose, receiptId, total, split, items, isPrivate, me }: { open: boolean; onClose: () => void; receiptId: string; total: number; split: SplitView; items: SplitItem[]; isPrivate: boolean; me: string }) {
  const id = useId();
  const [added, setAdded] = useState<PersonOption[]>([]);
  const everyone = [...split.everyone, ...added.filter((a) => !split.everyone.some((p) => p.who === a.who))];
  const person = (who: Who) => everyone.find((p) => p.who === who);
  const label = (who: Who) => (who === userWho(me) ? "Me" : (person(who)?.name.split(" ")[0] ?? "Someone"));

  const [payer, setPayer] = useState<Who>(split.suggestedPayer);
  const [picked, setPicked] = useState<Who[]>(split.people.map((p) => p.who));
  const [mode, setMode] = useState<SplitMode>(split.people.length > 1 ? split.mode : "even");
  const [typed, setTyped] = useState<Record<Who, string>>(() => Object.fromEntries(split.people.map((p) => [p.who, split.mode === "amount" ? centsToInput(p.cents) : ""])));
  const [lineWho, setLineWho] = useState<Record<string, Who[]>>(() => Object.fromEntries(items.map((i) => [i.id, i.who])));
  const [adding, setAdding] = useState<{ name: string; household: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const several = picked.length > 1;
  // Discounts aren't anyone's: they come off everyone's items in proportion.
  const countable = items.filter((i) => lineWeight(i.cents, total) > 0);
  const whoFor = (i: SplitItem) => (lineWho[i.id] ?? []).filter((w) => picked.includes(w));
  const undecided = countable.filter((i) => whoFor(i).length === 0);

  // By amount: a single empty field takes whatever is left.
  const amounts = picked.map((who) => ({ who, text: (typed[who] ?? "").trim() }));
  const bad = amounts.some((a) => a.text !== "" && parseMoney(a.text) === null);
  const blanks = amounts.filter((a) => a.text === "");
  const left = total - amounts.reduce((s, a) => s + (parseMoney(a.text) ?? 0), 0);
  const fits = !bad && (blanks.length === 0 ? left === 0 : blanks.length === 1 && (left === 0 || left > 0 === total > 0));
  const centsFor = (who: Who) => (blanks.length === 1 && blanks[0]!.who === who ? left : (parseMoney(typed[who] ?? "") ?? 0));

  const ready = picked.length > 0 && !adding && (!several || (mode === "amount" ? fits : mode === "item" ? undecided.length === 0 && countable.length > 0 : true));
  const people = picked.map((who) => ({ who, cents: several && mode === "amount" ? centsFor(who) : null }));
  const { parts } = shareOut({ total, payer, mode: several ? mode : "even", people, lines: items.map((i) => ({ cents: i.cents, who: whoFor(i) })) });

  const group = (who: Who) => person(who)?.groupId ?? who;
  const owing = [...parts].filter(([who, cents]) => cents !== 0 && group(who) !== group(payer));
  const newEyes = isPrivate ? picked.filter((w) => !isContact(w) && w !== userWho(me) && !split.people.some((p) => p.who === w)) : [];

  const toggle = (who: Who) => setPicked((l) => (l.includes(who) ? l.filter((x) => x !== who) : [...l, who]));
  const save = () =>
    start(async () => {
      setError(null);
      const r = await setSplit({ receiptId, paidById: payer.slice(2), mode: several ? mode : "even", people, lines: several && mode === "item" ? items.map((i) => ({ id: i.id, who: whoFor(i) })) : [] });
      if (!r.ok) return setError(r.error);
      onClose();
      toast({ message: "Saved" });
    });
  const add = () =>
    start(async () => {
      setError(null);
      const r = await addContact(adding!);
      if (!r.ok) return setError(r.error);
      setAdded((l) => [...l, r.person]);
      setPicked((l) => [...l, r.person.who]);
      setAdding(null);
    });

  const chip = (on: boolean) => `pressable flex min-h-11 items-center gap-2 rounded-full border py-1 pr-3.5 pl-1.5 text-callout ${on ? "border-accent bg-accent-soft text-ink" : "border-line bg-surface text-ink-2"}`;
  const block = "divide-y divide-line overflow-hidden rounded-2xl bg-surface-2";

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Who’s it for?"
      description={`${money(total)} in total`}
      footer={
        <button type="button" className="btn-primary h-12 w-full text-body" disabled={!ready || pending} onClick={save}>
          {pending && <Loader2 size={18} className="animate-spin" aria-hidden />} Save
        </button>
      }
    >
      <div className="space-y-4">
        <div className={block}>
          <FieldRow label="Paid by" htmlFor={`${id}-payer`}>
            <select id={`${id}-payer`} className={`${sheetInput} field`} value={payer} onChange={(e) => setPayer(e.target.value)}>
              {everyone
                .filter((p) => !isContact(p.who))
                .map((p) => (
                  <option key={p.who} value={p.who}>
                    {p.who === userWho(me) ? `${p.name} (me)` : p.name}
                  </option>
                ))}
            </select>
          </FieldRow>
        </div>

        <div role="group" aria-label="For" className="flex flex-wrap gap-2">
          {everyone.map((p) => (
            <button key={p.who} type="button" aria-pressed={picked.includes(p.who)} className={chip(picked.includes(p.who))} onClick={() => toggle(p.who)}>
              <Avatar name={p.name} color={p.color} size={28} />
              {label(p.who)}
              {picked.includes(p.who) && <Check size={15} className="text-accent" aria-hidden />}
            </button>
          ))}
          {!adding && (
            <button type="button" className={`${chip(false)} pl-3 text-accent`} onClick={() => setAdding({ name: "", household: false })}>
              <Plus size={17} aria-hidden /> Someone else
            </button>
          )}
        </div>

        {adding && (
          <form
            className={block}
            onSubmit={(e) => {
              e.preventDefault();
              if (adding.name.trim()) add();
            }}
          >
            <FieldRow label="Name" htmlFor={`${id}-name`}>
              <input id={`${id}-name`} className={sheetInput} autoFocus autoComplete="off" maxLength={60} value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} />
            </FieldRow>
            <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
              <label htmlFor={`${id}-household`} className="min-w-0">
                <span className="block text-body">Part of the household</span>
                <span className="block text-footnote text-ink-2">{adding.household ? "Their share counts in your spending" : "Their share doesn’t count in your spending"}</span>
              </label>
              <Switch id={`${id}-household`} checked={adding.household} onChange={(household) => setAdding({ ...adding, household })} />
            </div>
            <div className="flex gap-2 p-3">
              <button type="button" className="btn-secondary flex-1" onClick={() => setAdding(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary flex-1" disabled={pending || !adding.name.trim()}>
                Add
              </button>
            </div>
          </form>
        )}

        {several && (
          <>
            <div role="radiogroup" aria-label="How to split it" className="flex gap-1 rounded-xl bg-surface-2 p-1">
              {MODES.filter((m) => m.mode !== "item" || countable.length > 0).map((m) => (
                <button key={m.mode} type="button" role="radio" aria-checked={mode === m.mode} onClick={() => setMode(m.mode)} className={`min-h-11 flex-auto rounded-lg px-2 text-callout font-medium ${mode === m.mode ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-ink-2"}`}>
                  {m.label}
                </button>
              ))}
            </div>

            {mode === "item" && (
              <div>
                <ul className={block}>
                  {countable.map((i) => (
                    <li key={i.id} className="space-y-2 px-4 py-3">
                      <span className="flex justify-between gap-3 text-body">
                        <span className="min-w-0 truncate">{i.name}</span>
                        <span className="tnum shrink-0 text-ink-2">{money(i.cents)}</span>
                      </span>
                      <span role="group" aria-label={`${i.name} is for`} className="flex flex-wrap gap-2">
                        {picked.map((who) => {
                          const on = whoFor(i).includes(who);
                          return (
                            <button key={who} type="button" aria-pressed={on} className={`pressable min-h-11 rounded-full border px-3.5 text-callout ${on ? "border-accent bg-accent-soft text-ink" : "border-line bg-surface text-ink-2"}`} onClick={() => setLineWho((s) => ({ ...s, [i.id]: on ? whoFor(i).filter((w) => w !== who) : [...whoFor(i), who] }))}>
                              {label(who)}
                            </button>
                          );
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="px-4 pt-1.5 text-footnote text-ink-2">Tax, tip and discounts follow everyone’s items.</p>
                {undecided.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-callout text-ink-2">Give the {undecided.length === countable.length ? "items" : `other ${undecided.length}`} to</span>
                    {picked.map((who) => (
                      <button key={who} type="button" className="pressable min-h-11 rounded-full border border-line bg-surface px-3.5 text-callout text-accent" onClick={() => setLineWho((s) => ({ ...s, ...Object.fromEntries(undecided.map((i) => [i.id, [who]])) }))}>
                        {label(who)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className={block}>
              {picked.map((who) =>
                mode === "amount" ? (
                  <FieldRow key={who} label={label(who)} htmlFor={`${id}-${who}`}>
                    <input
                      id={`${id}-${who}`}
                      className={`${sheetInput} tnum max-w-40`}
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder={blanks.length === 1 && fits ? centsToInput(left) : "0.00"}
                      value={typed[who] ?? ""}
                      aria-invalid={((typed[who] ?? "").trim() !== "" && parseMoney(typed[who]) === null) || undefined}
                      onChange={(e) => setTyped((s) => ({ ...s, [who]: e.target.value }))}
                    />
                  </FieldRow>
                ) : (
                  <div key={who} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2 text-body">
                    <span className="min-w-0 truncate">{label(who)}</span>
                    <span className="tnum text-ink-2">{money(parts.get(who) ?? 0)}</span>
                  </div>
                ),
              )}
            </div>
            {mode === "amount" && !bad && !fits && (
              <p className="px-4 text-callout text-warn" role="status">
                {left > 0 === total > 0 && left !== 0 ? `${money(Math.abs(left))} left to give out` : left === 0 ? "Fill in every amount" : `${money(Math.abs(left))} too much`}
              </p>
            )}
          </>
        )}

        {ready && owing.length > 0 && (
          <p className="px-4 text-callout text-ink-2" role="status">
            {owing.map(([who, cents]) => `${label(who) === "Me" ? "You owe" : `${label(who)} owes`} ${payer === userWho(me) ? "you" : label(payer)} ${money(cents)}`).join(". ")}.
          </p>
        )}
        {newEyes.length > 0 && <p className="px-4 text-callout text-ink-2">This receipt is private. {newEyes.map(label).join(" and ")} will be able to see it.</p>}
        {error && (
          <p role="alert" className="rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
