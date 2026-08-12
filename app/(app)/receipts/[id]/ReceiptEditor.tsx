"use client";

import { Check, ChevronDown, Loader2, MoreHorizontal, Plus, RotateCcw, Sparkles, Trash2, X } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { money, parseMoney } from "@/lib/format";
import { TAX_TYPES } from "@/lib/taxes";
import { deleteReceipt, rereadReceipt, saveReceipt, type SaveReceiptInput } from "../actions";

interface CategoryOption {
  id: string;
  name: string;
  depth: 0 | 1;
  taxType: string | null;
}

type Item = SaveReceiptInput["items"][number];

const PAYMENT: [string, string][] = [
  ["", "Not shown"],
  ["card", "Card"],
  ["cash", "Cash"],
  ["mobile", "Phone / wallet"],
  ["gift_card", "Gift card"],
  ["check", "Check"],
  ["other", "Other"],
];

function MoneyInput(props: { id: string; value: string; onChange: (v: string) => void; disabled?: boolean; label?: string; invalid?: boolean }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3">$</span>
      <input
        id={props.id}
        inputMode="decimal"
        autoComplete="off"
        aria-label={props.label}
        aria-invalid={props.invalid || undefined}
        className={`input tnum pl-7 ${props.invalid ? "border-bad" : ""}`}
        value={props.value}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </div>
  );
}

function CategorySelect(props: { id?: string; value: string | null; onChange: (v: string | null) => void; categories: CategoryOption[]; disabled?: boolean; compact?: boolean; label?: string }) {
  return (
    <select
      id={props.id}
      aria-label={props.label}
      className={`input ${props.compact ? "min-h-9 sm:text-sm" : ""}`}
      value={props.value ?? ""}
      disabled={props.disabled}
      onChange={(e) => props.onChange(e.target.value || null)}
    >
      <option value="">{props.compact ? "Same as receipt" : "Choose a category"}</option>
      {props.categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.depth ? `\u2003${c.name}` : c.name}
        </option>
      ))}
    </select>
  );
}

export function ReceiptEditor({
  initial,
  editable,
  status,
  currentUserId,
  categories,
  people,
}: {
  initial: SaveReceiptInput;
  editable: boolean;
  status: string;
  currentUserId: string;
  categories: CategoryOption[];
  people: { id: string; name: string }[];
}) {
  const [v, setV] = useState<SaveReceiptInput>(initial);
  const [baseline, setBaseline] = useState(() => JSON.stringify(initial));
  const [openItem, setOpenItem] = useState<number | null>(null);
  const [more, setMore] = useState(false);
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  const dirty = JSON.stringify(v) !== baseline;
  const set = <K extends keyof SaveReceiptInput>(k: K, val: SaveReceiptInput[K]) => {
    setSaved(false);
    setV((s) => ({ ...s, [k]: val }));
  };
  const setItem = (i: number, patch: Partial<Item>) => {
    setSaved(false);
    setV((s) => ({ ...s, items: s.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  };

  const categoryChanged = v.categoryId !== initial.categoryId && Boolean(v.categoryId) && Boolean(v.merchantName.trim());
  const categoryName = categories.find((c) => c.id === v.categoryId)?.name;

  const itemsSum = useMemo(() => v.items.reduce((s, i) => s + (parseMoney(i.total) ?? 0), 0), [v.items]);
  const subtotal = parseMoney(v.subtotal);
  const total = parseMoney(v.total);
  const target = subtotal ?? (total !== null ? total - (parseMoney(v.tax) ?? 0) - (parseMoney(v.tip) ?? 0) : null);
  const itemsOff = v.items.length > 0 && target !== null && Math.abs(itemsSum - target) > 100;

  function submit(markReviewed: boolean) {
    setError(null);
    start(async () => {
      const r = await saveReceipt({ ...v, markReviewed, learnRule: v.learnRule && categoryChanged });
      if (r.ok) {
        setBaseline(JSON.stringify(v));
        setSaved(true);
      } else setError(r.error);
    });
  }

  const needsReview = status === "needs_review" || status === "failed";
  const disabled = !editable || pending;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit(needsReview);
      }}
    >
      <section className="card space-y-4 p-4">
        <div>
          <label className="label" htmlFor="merchant">
            Store
          </label>
          <input id="merchant" className="input" value={v.merchantName} disabled={disabled} onChange={(e) => set("merchantName", e.target.value)} placeholder="Where was this?" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="date">
              Date
            </label>
            <input id="date" type="date" className="input" value={v.purchaseDate} disabled={disabled} onChange={(e) => set("purchaseDate", e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="total">
              Total
            </label>
            <MoneyInput id="total" value={v.total} disabled={disabled} onChange={(x) => set("total", x)} invalid={v.total !== "" && total === null} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="category">
            Category
          </label>
          <CategorySelect
            id="category"
            value={v.categoryId}
            categories={categories}
            disabled={disabled}
            onChange={(id) => {
              const tax = categories.find((c) => c.id === id)?.taxType ?? null;
              setV((s) => ({ ...s, categoryId: id, taxType: s.taxType ?? tax }));
              setSaved(false);
            }}
          />
          {categoryChanged && editable && (
            <label className="mt-2 flex items-center gap-2 text-sm text-ink-2">
              <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={v.learnRule} onChange={(e) => set("learnRule", e.target.checked)} />
              Always file {v.merchantName.trim()} under {categoryName}
            </label>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="owner">
              Whose
            </label>
            <select id="owner" className="input" value={v.ownerId ?? ""} disabled={disabled} onChange={(e) => set("ownerId", e.target.value || null)}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === currentUserId ? `${p.name} (me)` : p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="taxType">
              Tax deductible
            </label>
            <select id="taxType" className="input" value={v.taxType ?? ""} disabled={disabled} onChange={(e) => set("taxType", e.target.value || null)}>
              <option value="">No</option>
              {Object.entries(TAX_TYPES).map(([k, t]) => (
                <option key={k} value={k}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-[var(--accent)]"
            checked={v.visibility === "private"}
            disabled={disabled}
            onChange={(e) => set("visibility", e.target.checked ? "private" : "household")}
          />
          Private (only the owner can see it)
        </label>

        <button type="button" className="flex items-center gap-1 text-sm font-medium text-accent" onClick={() => setMore((m) => !m)} aria-expanded={more}>
          <ChevronDown size={16} className={`transition ${more ? "rotate-180" : ""}`} /> {more ? "Fewer details" : "Subtotal, tax, payment, notes"}
        </button>
        {more && (
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ["subtotal", "Subtotal"],
                ["tax", "Tax"],
                ["tip", "Tip"],
                ["discount", "Savings"],
              ] as const
            ).map(([k, label]) => (
              <div key={k}>
                <label className="label" htmlFor={k}>
                  {label}
                </label>
                <MoneyInput id={k} value={v[k]} disabled={disabled} onChange={(x) => set(k, x)} invalid={v[k] !== "" && parseMoney(v[k]) === null} />
              </div>
            ))}
            <div>
              <label className="label" htmlFor="pay">
                Paid with
              </label>
              <select id="pay" className="input" value={v.paymentMethod} disabled={disabled} onChange={(e) => set("paymentMethod", e.target.value as SaveReceiptInput["paymentMethod"])}>
                {PAYMENT.map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="last4">
                Card ending
              </label>
              <input
                id="last4"
                className="input tnum"
                inputMode="numeric"
                maxLength={4}
                value={v.cardLast4}
                disabled={disabled}
                onChange={(e) => set("cardLast4", e.target.value.replace(/\D/g, "").slice(0, 4))}
              />
            </div>
            <div className="col-span-2">
              <label className="label" htmlFor="returnBy">
                Return by
              </label>
              <input id="returnBy" type="date" className="input" value={v.returnBy} disabled={disabled} onChange={(e) => set("returnBy", e.target.value)} />
            </div>
            <div className="col-span-2">
              <label className="label" htmlFor="notes">
                Notes
              </label>
              <textarea id="notes" rows={2} className="input py-2.5" value={v.notes} disabled={disabled} onChange={(e) => set("notes", e.target.value)} />
            </div>
          </div>
        )}
      </section>

      <section className="card p-4">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="font-semibold">Items</h2>
          {v.items.length > 0 && (
            <span className={`tnum text-sm ${itemsOff ? "text-warn" : "text-ink-2"}`}>
              {money(itemsSum)}
              {itemsOff && target !== null && <> of {money(target)}</>}
            </span>
          )}
        </div>
        {v.items.length === 0 && <p className="py-2 text-sm text-ink-3">No line items.</p>}
        <ul className="divide-y divide-line">
          {v.items.map((it, i) => (
            <li key={i} className="py-2">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <input
                    className="input min-h-9 border-transparent px-2 text-[15px] hover:border-line disabled:bg-transparent"
                    aria-label={`Item ${i + 1}`}
                    value={it.description}
                    disabled={disabled}
                    onChange={(e) => setItem(i, { description: e.target.value })}
                  />
                  {it.normalizedName && it.normalizedName.toLowerCase() !== it.description.toLowerCase() && (
                    <p className="truncate px-2 text-xs text-ink-3">{it.normalizedName}</p>
                  )}
                </div>
                <div className="w-24 shrink-0 sm:w-28">
                  <MoneyInput id={`item-${i}`} label={`Amount for item ${i + 1}`} value={it.total} disabled={disabled} onChange={(x) => setItem(i, { total: x })} invalid={parseMoney(it.total) === null} />
                </div>
                {editable && (
                  <button type="button" className="btn-ghost min-h-9 px-2" aria-label="Item details" aria-expanded={openItem === i} onClick={() => setOpenItem(openItem === i ? null : i)}>
                    <MoreHorizontal size={18} />
                  </button>
                )}
              </div>
              {openItem === i && editable && (
                <div className="mt-2 grid grid-cols-[5rem_1fr] gap-2 pl-2 sm:grid-cols-[5rem_1fr_10rem_auto]">
                  <input
                    className="input tnum min-h-9 sm:text-sm"
                    aria-label="Quantity"
                    inputMode="decimal"
                    value={it.quantity}
                    onChange={(e) => setItem(i, { quantity: Math.max(0.001, Number(e.target.value) || 1) })}
                  />
                  <CategorySelect compact label="Item category" value={it.categoryId} categories={categories} onChange={(id) => setItem(i, { categoryId: id })} />
                  <select className="input min-h-9 sm:text-sm" aria-label="Item tax type" value={it.taxType ?? ""} onChange={(e) => setItem(i, { taxType: e.target.value || null })}>
                    <option value="">Not deductible</option>
                    {Object.entries(TAX_TYPES).map(([k, t]) => (
                      <option key={k} value={k}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn-ghost min-h-9 px-2 text-bad"
                    onClick={() => {
                      setV((s) => ({ ...s, items: s.items.filter((_, j) => j !== i) }));
                      setOpenItem(null);
                    }}
                  >
                    <X size={16} /> Remove
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {editable && (
          <button
            type="button"
            className="btn-ghost mt-1 -ml-2 text-accent"
            onClick={() => {
              setV((s) => ({ ...s, items: [...s.items, { description: "", normalizedName: null, quantity: 1, total: "", categoryId: null, taxType: null }] }));
              setOpenItem(null);
            }}
          >
            <Plus size={17} /> Add item
          </button>
        )}
      </section>

      {error && (
        <p className="rounded-xl bg-bad-soft px-4 py-3 text-sm text-bad" role="alert">
          {error}
        </p>
      )}

      {editable && (
        <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-10 flex items-center gap-2 rounded-2xl border border-line bg-surface/95 p-2 shadow-lg backdrop-blur lg:bottom-4">
          {needsReview ? (
            <>
              <button type="submit" className="btn-primary flex-1" disabled={pending}>
                {pending ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Looks right, file it
              </button>
              <button type="button" className="btn-secondary" disabled={pending || !dirty} onClick={() => submit(false)}>
                Save
              </button>
            </>
          ) : (
            <button type="submit" className="btn-primary flex-1" disabled={pending || !dirty}>
              {pending ? <Loader2 size={18} className="animate-spin" /> : saved ? <Check size={18} /> : null}
              {saved && !dirty ? "Saved" : "Save changes"}
            </button>
          )}
          <div className="relative">
            <button type="button" className="btn-ghost px-3" aria-label="More actions" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
              <MoreHorizontal size={20} />
            </button>
            {menu && (
              <div className="card absolute right-0 bottom-full mb-2 w-60 overflow-hidden p-1" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-surface-2"
                  onClick={() => {
                    setMenu(false);
                    if (!confirm("Have Claude read this receipt again? Your edits on this receipt will be replaced.")) return;
                    start(async () => {
                      const r = await rereadReceipt(initial.id);
                      if (!r.ok) setError(r.error);
                    });
                  }}
                >
                  <Sparkles size={16} /> Read again with Claude
                </button>
                {dirty && (
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-surface-2"
                    onClick={() => {
                      setMenu(false);
                      setV(JSON.parse(baseline) as SaveReceiptInput);
                    }}
                  >
                    <RotateCcw size={16} /> Undo my changes
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-bad hover:bg-bad-soft"
                  onClick={() => {
                    setMenu(false);
                    if (!confirm("Delete this receipt?")) return;
                    start(async () => {
                      const r = await deleteReceipt(initial.id);
                      if (r && !r.ok) setError(r.error);
                    });
                  }}
                >
                  <Trash2 size={16} /> Delete receipt
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </form>
  );
}
