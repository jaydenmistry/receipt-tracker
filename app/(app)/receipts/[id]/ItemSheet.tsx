"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Sheet } from "@/components/Sheet";
import { UnsavedFooter, useUnsaved } from "@/components/Unsaved";
import { parseMoney } from "@/lib/format";
import { TAX_TYPES } from "@/lib/taxes";
import type { SaveReceiptInput } from "../actions";

type Item = SaveReceiptInput["items"][number];

export interface CategoryOption {
  id: string;
  name: string;
  depth: 0 | 1;
  taxType: string | null;
  icon: string | null;
  color: string | null;
}

/**
 * One line item, edited in a sheet. Works on a copy: Done hands it back, and
 * closing any other way (the X, Escape, a swipe down) asks if it changed.
 * Mount with a fresh key each time it opens.
 */
export function ItemSheet({
  open,
  item,
  isNew,
  categories,
  onSave,
  onRemove,
  onClose,
}: {
  open: boolean;
  item: Item;
  isNew: boolean;
  categories: CategoryOption[];
  onSave: (item: Item) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [d, setD] = useState(item);
  const [qty, setQty] = useState(String(item.quantity));
  const amount = parseMoney(d.total);
  const quantity = Number(qty);
  const qtyOk = qty.trim() !== "" && Number.isFinite(quantity) && quantity > 0 && quantity <= 100_000;
  const valid = d.description.trim().length > 0 && amount !== null && qtyOk;
  const set = (patch: Partial<Item>) => setD((x) => ({ ...x, ...patch }));

  const { asking, onHold } = useUnsaved(JSON.stringify([d, qty]));
  const done = (
    <button type="submit" form="item-form" className={`btn-primary ${asking ? "h-12 text-body" : "flex-1"}`} disabled={!valid}>
      {isNew ? "Add item" : "Done"}
    </button>
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      onHold={onHold}
      title={isNew ? "New item" : "Item"}
      footer={
        asking ? (
          <UnsavedFooter onDiscard={onClose}>{done}</UnsavedFooter>
        ) : (
          <div className="flex gap-2">
            {!isNew && (
              <button type="button" className="btn-secondary text-bad" onClick={onRemove}>
                <Trash2 size={17} aria-hidden /> Remove
              </button>
            )}
            {done}
          </div>
        )
      }
    >
      <form
        id="item-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onSave({ ...d, description: d.description.trim(), quantity });
        }}
      >
        <div>
          <label className="label" htmlFor="item-desc">
            What it was
          </label>
          <input id="item-desc" className="input" value={d.description} autoFocus={isNew} onChange={(e) => set({ description: e.target.value })} placeholder="As printed on the receipt" />
          {d.normalizedName && d.normalizedName.toLowerCase() !== d.description.toLowerCase() && <p className="mt-1 px-1 text-footnote text-ink-2">We read it as {d.normalizedName}</p>}
        </div>
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <div>
            <label className="label" htmlFor="item-amount">
              Amount
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3" aria-hidden>
                $
              </span>
              <input
                id="item-amount"
                inputMode="decimal"
                autoComplete="off"
                className="input tnum pl-7"
                value={d.total}
                aria-invalid={(d.total !== "" && amount === null) || undefined}
                onChange={(e) => set({ total: e.target.value })}
                placeholder="0.00"
              />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="item-qty">
              Quantity
            </label>
            <input
              id="item-qty"
              inputMode="decimal"
              className="input tnum"
              value={qty}
              aria-invalid={!qtyOk || undefined}
              onChange={(e) => setQty(e.target.value)}
            />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="item-cat">
            Category
          </label>
          <select id="item-cat" className="input" value={d.categoryId ?? ""} onChange={(e) => set({ categoryId: e.target.value || null })}>
            <option value="">Same as the receipt</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.depth ? `\u2003${c.name}` : c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="item-tax">
            Tax deductible
          </label>
          <select id="item-tax" className="input" value={d.taxType ?? ""} onChange={(e) => set({ taxType: e.target.value || null })}>
            <option value="">No</option>
            {Object.entries(TAX_TYPES).map(([k, t]) => (
              <option key={k} value={k}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </form>
    </Sheet>
  );
}
