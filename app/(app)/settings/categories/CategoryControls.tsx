"use client";

import { Check, ChevronRight, Loader2, Plus } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { CATEGORY_ICONS, CategoryIcon } from "@/components/CategoryIcon";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";
import { CATEGORY_COLORS, CATEGORY_ICON_NAMES } from "@/lib/category-style";
import { saveCategory, setCategoryArchived } from "./actions";

export interface CategoryView {
  id: string;
  name: string;
  icon: string;
  color: string;
  taxType: string | null;
  archived: boolean;
  parentId: string | null;
}

type TaxOption = { value: string; label: string };

const plural = (n: number) => (n === 1 ? "1 receipt" : `${n} receipts`);

/**
 * The editor sheet for one category, new or existing. Its parent keys it per
 * opening, so every time it opens the fields start from the saved values.
 */
function CategorySheet({
  open,
  onClose,
  initial,
  parentId,
  parentName,
  parentColor,
  count,
  taxOptions,
}: {
  open: boolean;
  onClose: () => void;
  initial?: CategoryView;
  parentId: string | null;
  parentName?: string;
  parentColor?: string;
  count?: number;
  taxOptions: TaxOption[];
}) {
  const id = useId();
  const [name, setName] = useState(initial?.name ?? "");
  const [icon, setIcon] = useState(initial?.icon ?? "tag");
  const [color, setColor] = useState(initial?.color ?? parentColor ?? CATEGORY_COLORS[8]!);
  const [taxType, setTaxType] = useState(initial?.taxType ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const isChild = Boolean(parentId);
  const shown = isChild ? (parentColor ?? color) : color;

  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveCategory({ id: initial?.id, parentId, name, icon, color: isChild ? undefined : color, taxType: taxType || null });
      if (r.ok) onClose();
      else setError(r.error);
    });

  const archive = (cat: CategoryView) =>
    start(async () => {
      setError(null);
      const r = await setCategoryArchived(cat.id, !cat.archived);
      if (!r.ok) return setError(r.error);
      onClose();
      if (!cat.archived) toast({ message: `Archived ${cat.name}`, action: { label: "Undo", run: async () => void (await setCategoryArchived(cat.id, false)) } });
    });

  const title = initial ? initial.name : isChild ? "New subcategory" : "New category";
  const description = initial ? `${plural(count ?? 0)}${initial.archived ? " · archived" : ""}` : parentName ? `In ${parentName}` : "Claude can file receipts under it once it's added.";

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        !initial?.archived && (
          <button type="submit" form={`${id}-form`} className="btn-primary h-12 w-full text-body" disabled={pending || !name.trim()}>
            {pending && <Loader2 size={16} className="animate-spin" aria-hidden />}
            {initial ? "Save" : "Add"}
          </button>
        )
      }
    >
      <form
        id={`${id}-form`}
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <fieldset disabled={initial?.archived} className="space-y-6">
          <div className="flex items-center gap-3">
            <CategoryIcon icon={icon} color={shown} size="lg" />
            <div className="min-w-0 flex-1">
              <label className="sr-only" htmlFor={`${id}-name`}>
                Name
              </label>
              <input id={`${id}-name`} className="input" placeholder={isChild ? "Subcategory name" : "Category name"} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </div>
          </div>

          <fieldset>
            <legend className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">Icon</legend>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1 rounded-2xl bg-surface-2 p-2">
              {CATEGORY_ICON_NAMES.map((n) => {
                const Icon = CATEGORY_ICONS[n]!;
                return (
                  <button
                    key={n}
                    type="button"
                    aria-label={n.replace(/-/g, " ")}
                    aria-pressed={n === icon}
                    onClick={() => setIcon(n)}
                    className="pressable flex size-11 items-center justify-center justify-self-center rounded-xl text-ink-2 hover:bg-surface aria-pressed:bg-accent-soft aria-pressed:text-accent"
                  >
                    <Icon size={19} aria-hidden />
                  </button>
                );
              })}
            </div>
          </fieldset>

          {!isChild && (
            <fieldset>
              <legend className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">Color</legend>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1 rounded-2xl bg-surface-2 p-2">
                {CATEGORY_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    aria-pressed={c === color}
                    onClick={() => setColor(c)}
                    className="pressable flex size-11 items-center justify-center justify-self-center rounded-full ring-offset-2 ring-offset-surface-2 aria-pressed:ring-2 aria-pressed:ring-ink"
                    style={{ background: c }}
                  >
                    {c === color && <Check size={16} className="text-white" aria-hidden />}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {isChild && <p className="px-4 text-footnote text-ink-2">Subcategories use {parentName ? `${parentName}'s` : "their parent's"} color.</p>}

          <div>
            <label className="block px-4 pb-1.5 text-footnote font-semibold text-ink-2" htmlFor={`${id}-tax`}>
              Tax treatment for things filed here
            </label>
            <select id={`${id}-tax`} className="input" value={taxType} onChange={(e) => setTaxType(e.target.value)}>
              <option value="">None</option>
              {taxOptions.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </fieldset>

        {error && (
          <p className="px-4 text-callout text-bad" role="alert">
            {error}
          </p>
        )}

        {initial && (
          <div>
            <div className="overflow-hidden rounded-2xl bg-surface-2">
              <button
                type="button"
                className={`flex min-h-12 w-full items-center justify-center gap-2 px-4 text-body active:bg-surface ${initial.archived ? "text-accent" : "text-bad"}`}
                disabled={pending}
                onClick={() => archive(initial)}
              >
                {initial.archived ? `Restore ${initial.name}` : `Archive ${initial.name}`}
              </button>
            </div>
            <p className="px-4 pt-1.5 text-footnote text-ink-2">
              {initial.archived ? "It comes back as a filing choice." : "It stops being a filing choice. Receipts already filed under it keep it."}
            </p>
          </div>
        )}
      </form>
    </Sheet>
  );
}

/** One category in the list: tap to edit it in a sheet. */
export function CategoryRow({
  cat,
  parentName,
  parentColor,
  count,
  taxLabel,
  taxOptions,
}: {
  cat: CategoryView;
  parentName?: string;
  parentColor?: string;
  count: number;
  taxLabel: string | null;
  taxOptions: TaxOption[];
}) {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(0);
  const child = Boolean(cat.parentId);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpened((n) => n + 1);
          setOpen(true);
        }}
        className={`flex min-h-12 w-full items-center gap-3 py-2 pr-4 text-left hover:bg-surface-2 active:bg-surface-2 ${child ? "pl-12" : "pl-4"} ${cat.archived ? "opacity-55" : ""}`}
      >
        <CategoryIcon icon={cat.icon} color={parentColor ?? cat.color} size={child ? "sm" : "md"} />
        <span className="min-w-0 flex-1">
          <span className={`block truncate ${child ? "text-callout" : "text-body"}`}>{cat.name}</span>
          <span className="block truncate text-footnote text-ink-2">
            {plural(count)}
            {taxLabel && ` · ${taxLabel}`}
            {cat.archived && " · archived"}
          </span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
      </button>
      <CategorySheet key={opened} open={open} onClose={() => setOpen(false)} initial={cat} parentId={cat.parentId} parentName={parentName} parentColor={parentColor} count={count} taxOptions={taxOptions} />
    </>
  );
}

/** "Add a subcategory" as the last row of a group, or "New category" as a full-width button. */
export function AddCategory({ parentId, parentName, parentColor, taxOptions }: { parentId: string | null; parentName?: string; parentColor?: string; taxOptions: TaxOption[] }) {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(0);
  const show = () => {
    setOpened((n) => n + 1);
    setOpen(true);
  };
  return (
    <>
      {parentId ? (
        <button type="button" onClick={show} className="flex min-h-11 w-full items-center gap-3 py-2 pr-4 pl-12 text-left text-callout text-accent hover:bg-surface-2 active:bg-surface-2">
          <span className="flex size-7 shrink-0 items-center justify-center">
            <Plus size={16} aria-hidden />
          </span>
          Add a subcategory
        </button>
      ) : (
        <button type="button" onClick={show} className="btn-secondary w-full">
          <Plus size={16} aria-hidden /> New category
        </button>
      )}
      <CategorySheet key={opened} open={open} onClose={() => setOpen(false)} parentId={parentId} parentName={parentName} parentColor={parentColor} taxOptions={taxOptions} />
    </>
  );
}
