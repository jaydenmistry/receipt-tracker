"use client";

import { ChevronLeft, ChevronRight, EyeOff, Loader2, Pencil, Plus } from "lucide-react";
import { useId, useRef, useState, useTransition } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";
import { centsToInput, money, parseMoney } from "@/lib/format";
import { saveBudget, setSeriesDismissed } from "./actions";

interface Target {
  categoryId: string | null;
  label: string;
  cents: number | null;
  spent: number;
}

/** A budget's edit button (or "Set budget" when there is none), opening the amount sheet. */
export function BudgetEdit({ compact = false, monthLabel, ...target }: Target & { compact?: boolean; monthLabel: string }) {
  const [open, setOpen] = useState(false);
  const aria = target.cents ? `Edit ${target.label} budget` : `Set ${target.label} budget`;
  return (
    <>
      {compact ? (
        <button type="button" className="pressable -my-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-3 hover:text-accent" onClick={() => setOpen(true)} aria-label={aria} title={aria}>
          <Pencil size={16} aria-hidden />
        </button>
      ) : (
        <button type="button" className="pressable -my-2 flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-callout font-medium text-accent" onClick={() => setOpen(true)} aria-label={aria}>
          {target.cents ? <Pencil size={15} aria-hidden /> : <Plus size={16} aria-hidden />} {target.cents ? "Edit" : "Set budget"}
        </button>
      )}
      <AmountSheet open={open} onClose={() => setOpen(false)} target={target} monthLabel={monthLabel} />
    </>
  );
}

/** "Add a category budget": pick a category, then the amount, in one sheet. */
export function AddBudget({ categories, monthLabel }: { categories: (Target & { icon: string; color: string })[]; monthLabel: string }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Target | null>(null);
  const close = () => {
    setOpen(false);
    setPicked(null);
  };
  return (
    <>
      <button type="button" className="btn-secondary mt-4 w-full" onClick={() => setOpen(true)}>
        <Plus size={17} aria-hidden /> Add a category budget
      </button>
      {picked ? (
        <AmountSheet open={open} onClose={close} onBack={() => setPicked(null)} target={picked} monthLabel={monthLabel} />
      ) : (
        <Sheet open={open} onClose={close} title="Add a budget" description="Pick a category. Its budget covers everything under it.">
          <ul className="-mx-1 divide-y divide-line">
            {categories.map((c) => (
              <li key={c.categoryId}>
                <button type="button" onClick={() => setPicked(c)} className="pressable flex min-h-14 w-full items-center gap-3 rounded-lg px-1 py-2 text-left">
                  <CategoryIcon icon={c.icon} color={c.color} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body">{c.label}</span>
                    {c.spent > 0 && <span className="block text-footnote text-ink-2">{money(c.spent, { whole: true })} in {monthLabel}</span>}
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </>
  );
}

/** Round amounts near what's being spent, as one-tap starting points. */
function quickAmounts(t: Target): number[] {
  const base = Math.max(t.spent, t.cents ?? 0, 10_000);
  const pow = 10 ** Math.floor(Math.log10(base / 4));
  const step = [1, 2.5, 5, 10].map((m) => m * pow).find((s) => base / s <= 12) ?? 10 * pow;
  const round = (c: number) => Math.ceil(c / step) * step;
  return [...new Set([0.75, 1, 1.25, 1.5].map((f) => round(base * f)))].slice(0, 4);
}

function AmountSheet({ open, onClose, onBack, target, monthLabel }: { open: boolean; onClose: () => void; onBack?: () => void; target: Target; monthLabel: string }) {
  const initial = target.cents ? centsToInput(target.cents).replace(/\.00$/, "") : "";
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  // Each opening starts from the saved amount (state adjusted during render, as React advises over an effect).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setValue(initial);
      setError(null);
    }
  }

  const cents = value.trim() === "" ? null : parseMoney(value);
  const invalid = value.trim() !== "" && (cents === null || cents < 0);
  const name = target.categoryId ? `${target.label} budget` : "overall budget";

  const save = (amount: string, after?: () => void) =>
    start(async () => {
      const r = await saveBudget(target.categoryId, amount);
      if (!r.ok) return void setError(r.error);
      onClose();
      after?.();
    });

  const remove = () =>
    save("", () => {
      const was = target.cents;
      toast({
        message: `Removed the ${name}`,
        action: was
          ? {
              label: "Undo",
              run: async () => {
                const r = await saveBudget(target.categoryId, String(was / 100));
                if (!r.ok) toast({ message: r.error, tone: "error" });
              },
            }
          : undefined,
      });
    });

  return (
    <Sheet
      open={open}
      onClose={() => !pending && onClose()}
      title={target.categoryId ? `${target.label} budget` : "Overall budget"}
      description="Per month, for the whole household."
      footer={
        <div className="flex gap-2">
          {target.cents !== null && (
            <button type="button" className="btn-secondary h-12 flex-1 text-bad" disabled={pending} onClick={remove}>
              Remove
            </button>
          )}
          <button type="submit" form={`${id}-form`} className="btn-primary h-12 flex-[2] text-[16px]" disabled={pending || invalid || cents === null || cents === target.cents}>
            {pending && <Loader2 size={17} className="animate-spin" aria-hidden />} Save
          </button>
        </div>
      }
    >
      {onBack && (
        <button type="button" onClick={onBack} className="pressable -mt-2 mb-2 -ml-1 inline-flex min-h-11 items-center gap-0.5 rounded-lg pr-2 text-body text-accent">
          <ChevronLeft size={22} aria-hidden /> Categories
        </button>
      )}
      <form
        id={`${id}-form`}
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid && cents !== null) save(value);
        }}
      >
        <label htmlFor={`${id}-input`} className="sr-only">
          Monthly amount in dollars
        </label>
        <div className="flex items-baseline justify-center gap-1 py-4" onClick={() => input.current?.focus()}>
          <span className="text-[2rem] font-semibold text-ink-3" aria-hidden>
            $
          </span>
          <input
            ref={input}
            id={`${id}-input`}
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            placeholder="0"
            value={value}
            onChange={(e) => {
              setValue(e.target.value.replace(/[^\d.,]/g, ""));
              setError(null);
            }}
            aria-invalid={invalid || undefined}
            aria-describedby={`${id}-help`}
            style={{ width: `${Math.max(1, value.length || 1) + 0.5}ch` }}
            className="tnum max-w-full min-w-[2ch] bg-transparent text-[3rem] leading-none font-semibold tracking-[-0.03em] outline-none placeholder:text-ink-3"
          />
        </div>
        <p id={`${id}-help`} className={`text-center text-footnote ${invalid || error ? "text-bad" : "text-ink-2"}`} role={error ? "alert" : undefined}>
          {error ?? (invalid ? "Enter an amount like 450." : `${money(target.spent, { whole: true })} spent in ${monthLabel}`)}
        </p>
        <div className="mx-auto mt-5 grid max-w-sm grid-cols-4 gap-2" role="group" aria-label="Quick amounts">
          {quickAmounts(target).map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => setValue(String(q / 100))}
              aria-pressed={cents === q}
              className={`pressable tnum min-h-11 rounded-full border px-1 text-callout font-medium ${cents === q ? "border-accent bg-accent-soft text-ink" : "border-line text-ink-2"}`}
            >
              {money(q, { whole: true })}
            </button>
          ))}
        </div>
      </form>
    </Sheet>
  );
}

export function DismissSeries({ id, dismissed }: { id: string; dismissed: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="pressable -my-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-lg px-2 text-footnote text-ink-2"
      disabled={pending}
      title={dismissed ? "Show again" : "Not a recurring charge"}
      onClick={() => start(async () => void (await setSeriesDismissed(id, !dismissed)))}
    >
      {pending ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <EyeOff size={14} aria-hidden />}
      <span className={dismissed ? "" : "sr-only sm:not-sr-only"}>{dismissed ? "Restore" : "Hide"}</span>
    </button>
  );
}
