"use client";

import { Loader2, Plus } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { FieldRow, sheetInput } from "@/components/Grouped";
import { PeoplePicker, personChip } from "@/components/PeoplePicker";
import { Sheet } from "@/components/Sheet";
import { SwitchField } from "@/components/Switch";
import { toast } from "@/components/Toaster";
import { UnsavedFooter, useUnsaved } from "@/components/Unsaved";
import { centsToInput, money, parseMoney } from "@/lib/format";
import { groupBy } from "@/lib/group-by";
import type { PersonOption } from "@/lib/split";
import { choices, type Cover, coversOn, coverText, justOne, sameWho } from "@/lib/split/choices";
import { inTheEnd, isContact, lineWeight, type Share, shareOut, type SplitMode, userWho, type Who } from "@/lib/split/shares";
import { addContact, setSplit } from "../../payback/actions";

/** Who a receipt is for right now, as the server worked it out. */
export interface SplitView {
  payer: Who;
  /** Someone said who paid, rather than it being assumed. */
  payerKnown: boolean;
  /** Whoever's card it is, if nobody said who paid. */
  suggestedPayer: Who;
  mode: SplitMode;
  people: Share[];
  shares: { who: Who; cents: number }[];
  off: boolean;
  /** Nobody said who it's for: it's how the receipt started, for people who pay together or whose things are covered. */
  open: boolean;
  /** Made private now, it would be only for whoever is looking. */
  alone: boolean;
  /** Someone else's friends are in on it, who aren't mentioned: only whoever split it can change it. */
  fixed: boolean;
  /** Who usually covers the things of whoever is looking. */
  cover: Who[] | null;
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

/** The one choice it's for, in equal parts: "Parents", or "Everyone". */
export const wholeGroup = (split: Pick<SplitView, "people" | "mode" | "everyone">, me: string) =>
  split.people.length > 1 && split.mode === "even"
    ? choices(split.everyone, userWho(me)).find((c) =>
        sameWho(
          c.who,
          split.people.map((p) => p.who),
        ),
      )
    : undefined;

/** Who paid, who it's for, and how it's divided. Mount with a fresh key each time it opens. */
export function SplitSheet({ open, onClose, receiptId, total, split, items, isPrivate, me }: { open: boolean; onClose: () => void; receiptId: string; total: number; split: SplitView; items: SplitItem[]; isPrivate: boolean; me: string }) {
  const id = useId();
  const [added, setAdded] = useState<PersonOption[]>([]);
  const everyone = [...split.everyone, ...added.filter((a) => !split.everyone.some((p) => p.who === a.who))];
  const person = (who: Who) => everyone.find((p) => p.who === who);
  const label = (who: Who) => (who === userWho(me) ? "Me" : (person(who)?.short ?? "Someone"));

  const [payer, setPayer] = useState<Who>(split.suggestedPayer);
  const [picked, setPicked] = useState<Who[]>(split.people.map((p) => p.who));
  const [mode, setMode] = useState<SplitMode>(split.people.length > 1 ? split.mode : "even");
  const [typed, setTyped] = useState<Record<Who, string>>(() => Object.fromEntries(split.people.map((p) => [p.who, split.mode === "amount" ? centsToInput(p.cents) : ""])));
  const [lineWho, setLineWho] = useState<Record<string, Who[]>>(() => Object.fromEntries(items.map((i) => [i.id, i.who])));
  const [adding, setAdding] = useState<{ name: string; household: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const all = choices(everyone, userWho(me));
  const [splitting, setSplitting] = useState(split.people.length > 1 && !wholeGroup(split, me));
  const several = splitting && picked.length > 1;
  // Whose part is covered, by the first of them, once it's been flipped. Until then it's as saved; for someone new to it, as usual, but not when it's private.
  const [flipped, setFlipped] = useState<Record<Who, boolean>>({});
  const covers = coversOn(picked, everyone, userWho(me), split.cover, split.people);
  const isOn = (c: Cover) => {
    const saved = split.people.find((p) => p.who === c.of[0]);
    return flipped[c.of[0]!] ?? (saved ? Boolean(saved.coveredBy) : !isPrivate);
  };
  const coveredBy = (who: Who) => covers.find((c) => c.of.includes(who) && isOn(c))?.by;
  // For one item, people who pay together are one choice, if all of them are in on it.
  const together = all.filter((c) => c.kind === "together" && c.who.every((w) => picked.includes(w)));
  const sides = [...all.filter((c) => c.kind === "one" && picked.includes(c.who[0]!) && !together.some((g) => g.who.includes(c.who[0]!))), ...together].sort((a, b) => all.indexOf(a) - all.indexOf(b));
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
  const people = picked.map((who): Share => {
    const by = coveredBy(who);
    return { who, cents: several && mode === "amount" ? centsFor(who) : null, ...(by ? { coveredBy: by } : {}) };
  });
  const { parts } = shareOut({ total, payer, mode: several ? mode : "even", people, lines: items.map((i) => ({ cents: i.cents, who: whoFor(i) })) });

  // People who pay together owe as one.
  const group = (who: Who) => person(who)?.groupId ?? who;
  const owing = [
    ...groupBy(
      [...inTheEnd(people, parts)].filter(([who, cents]) => cents !== 0 && group(who) !== group(payer)),
      ([who]) => group(who),
    ).values(),
  ].map((l) => ({
    who: l.some(([w]) => w === userWho(me)) ? "You owe" : l.length > 1 ? `${person(l[0]![0])!.group} owe` : `${label(l[0]![0])} owes`,
    cents: l.reduce((s, [, c]) => s + c, 0),
  }));
  const seers = (l: Share[]) => l.flatMap((p) => [p.who, ...(p.coveredBy ?? [])]);
  const newEyes = isPrivate ? [...new Set(seers(people))].filter((w) => !isContact(w) && w !== userWho(me) && !seers(split.people).includes(w)) : [];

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
      setPicked((l) => (splitting ? [...l, r.person.who] : [r.person.who]));
      setAdding(null);
    });

  const block = "divide-y divide-line overflow-hidden rounded-2xl bg-surface-2";
  const { asking, onHold } = useUnsaved(JSON.stringify([payer, picked, picked.map(coveredBy), several && mode, several && mode === "amount" && typed, several && mode === "item" && lineWho]));
  const saveButton = (
    <button type="button" className="btn-primary h-12 w-full text-body" disabled={!ready || pending} onClick={save}>
      {pending && <Loader2 size={18} className="animate-spin" aria-hidden />} Save
    </button>
  );

  return (
    <Sheet open={open} onClose={onClose} onHold={pending ? undefined : onHold} title="Who’s it for?" description={`${money(total)} in total`} footer={asking ? <UnsavedFooter onDiscard={onClose}>{saveButton}</UnsavedFooter> : saveButton}>
      <div className="space-y-4">
        <div className={block}>
          <FieldRow label="Paid by" htmlFor={`${id}-payer`}>
            <select id={`${id}-payer`} className={`${sheetInput} field`} value={payer} onChange={(e) => setPayer(e.target.value)}>
              {everyone
                .filter((p) => !isContact(p.who))
                .map((p) => (
                  <option key={p.who} value={p.who}>
                    {p.who === userWho(me) ? "Me" : p.name}
                  </option>
                ))}
            </select>
          </FieldRow>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between gap-3 px-1">
            <span className="text-footnote font-semibold text-ink-2">For</span>
            <button
              type="button"
              className="hit min-h-9 text-callout font-medium text-accent"
              aria-pressed={splitting}
              onClick={() => {
                setSplitting(!splitting);
                if (splitting) setPicked((l) => justOne(l, all));
              }}
            >
              {splitting ? "Don’t split" : "Split it"}
            </button>
          </div>
          <PeoplePicker aria-label="For" choices={all} picked={picked} splitting={splitting} onPick={setPicked}>
            {!adding && (
              <button type="button" className={`${personChip(false)} pl-3 text-accent`} onClick={() => setAdding({ name: "", household: false })}>
                <Plus size={17} aria-hidden /> Someone else
              </button>
            )}
          </PeoplePicker>
          {splitting && picked.length < 2 && !adding && <p className="px-1 pt-2 text-footnote text-ink-2">Tap everyone who’s in on it.</p>}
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
            <SwitchField label="Part of the household" detail={adding.household ? "Their share counts in your spending" : "Their share doesn’t count in your spending"} checked={adding.household} onChange={(household) => setAdding({ ...adding, household })} />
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

        {covers.length > 0 && !adding && (
          <div className={block}>
            {covers.map((c) => (
              <SwitchField key={c.of[0]} label={coverText(c, all, userWho(me), c.of.length === picked.length)} checked={isOn(c)} disabled={pending} onChange={(on) => setFlipped((s) => ({ ...s, [c.of[0]!]: on }))} />
            ))}
          </div>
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
                        {sides.map((c) => {
                          const on = c.who.every((w) => whoFor(i).includes(w));
                          return (
                            <button key={c.key} type="button" aria-pressed={on} className={`pressable min-h-11 rounded-full border px-3.5 text-callout ${on ? "border-accent bg-accent-soft text-ink" : "border-line bg-surface text-ink-2"}`} onClick={() => setLineWho((s) => ({ ...s, [i.id]: on ? whoFor(i).filter((w) => !c.who.includes(w)) : [...new Set([...whoFor(i), ...c.who])] }))}>
                              {c.label}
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
                    {sides.map((c) => (
                      <button key={c.key} type="button" className="pressable min-h-11 rounded-full border border-line bg-surface px-3.5 text-callout text-accent" onClick={() => setLineWho((s) => ({ ...s, ...Object.fromEntries(undecided.map((i) => [i.id, c.who])) }))}>
                        {c.label}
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
            {owing.map((o) => `${o.who} ${payer === userWho(me) ? "you" : label(payer)} ${money(o.cents)}`).join(". ")}.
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
