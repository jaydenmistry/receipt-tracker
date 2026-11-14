"use client";

import { Archive, ArchiveRestore, Check, Loader2, Pencil, Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { CATEGORY_ICONS, CategoryIcon } from "@/components/CategoryIcon";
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

function Editor({
  initial,
  parentId,
  parentColor,
  taxOptions,
  onDone,
}: {
  initial?: CategoryView;
  parentId: string | null;
  parentColor?: string;
  taxOptions: TaxOption[];
  onDone: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [icon, setIcon] = useState(initial?.icon ?? "tag");
  const [color, setColor] = useState(initial?.color ?? parentColor ?? CATEGORY_COLORS[8]!);
  const [taxType, setTaxType] = useState(initial?.taxType ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const isChild = Boolean(parentId ?? initial?.parentId);
  const shown = isChild ? (parentColor ?? color) : color;

  return (
    <form
      className="space-y-3 rounded-2xl border border-line bg-surface-2/50 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await saveCategory({ id: initial?.id, parentId, name, icon, color: isChild ? undefined : color, taxType: taxType || null });
          if (r.ok) onDone();
          else setError(r.error);
        });
      }}
    >
      <div className="flex items-center gap-3">
        <CategoryIcon icon={icon} color={shown} size="lg" />
        <div className="min-w-0 flex-1">
          <label className="sr-only" htmlFor={`cat-name-${initial?.id ?? parentId ?? "new"}`}>
            Name
          </label>
          <input id={`cat-name-${initial?.id ?? parentId ?? "new"}`} className="input" placeholder={isChild ? "Subcategory name" : "Category name"} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
      </div>
      <fieldset>
        <legend className="mb-1.5 text-footnote font-medium text-ink-2">Icon</legend>
        <div className="flex flex-wrap gap-1.5">
          {CATEGORY_ICON_NAMES.map((n) => {
            const Icon = CATEGORY_ICONS[n]!;
            return (
              <button
                key={n}
                type="button"
                aria-label={n.replace(/-/g, " ")}
                aria-pressed={n === icon}
                onClick={() => setIcon(n)}
                className="flex size-9 items-center justify-center rounded-xl text-ink-2 hover:bg-surface aria-pressed:bg-accent-soft aria-pressed:text-accent"
              >
                <Icon size={17} />
              </button>
            );
          })}
        </div>
      </fieldset>
      {!isChild && (
        <fieldset>
          <legend className="mb-1.5 text-footnote font-medium text-ink-2">Color</legend>
          <div className="flex flex-wrap gap-1.5">
            {CATEGORY_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                aria-pressed={c === color}
                onClick={() => setColor(c)}
                className="flex size-8 items-center justify-center rounded-full ring-offset-2 ring-offset-surface aria-pressed:ring-2 aria-pressed:ring-ink"
                style={{ background: c }}
              >
                {c === color && <Check size={14} className="text-white" />}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <div>
        <label className="mb-1.5 block text-footnote font-medium text-ink-2" htmlFor={`cat-tax-${initial?.id ?? parentId ?? "new"}`}>
          Tax treatment for things filed here
        </label>
        <select id={`cat-tax-${initial?.id ?? parentId ?? "new"}`} className="input" value={taxType} onChange={(e) => setTaxType(e.target.value)}>
          <option value="">None</option>
          {taxOptions.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="text-callout text-bad">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={pending || !name.trim()}>
          {pending && <Loader2 size={16} className="animate-spin" />} {initial ? "Save" : "Add"}
        </button>
        <button type="button" className="btn-ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function CategoryRow({ cat, parentColor, count, taxLabel, taxOptions }: { cat: CategoryView; parentColor?: string; count: number; taxLabel: string | null; taxOptions: TaxOption[] }) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (editing) return <Editor initial={cat} parentId={cat.parentId} parentColor={parentColor} taxOptions={taxOptions} onDone={() => setEditing(false)} />;
  return (
    <div className={`flex items-center gap-3 py-2 ${cat.archived ? "opacity-55" : ""}`}>
      <CategoryIcon icon={cat.icon} color={parentColor ?? cat.color} size={cat.parentId ? "sm" : "md"} />
      <div className="min-w-0 flex-1">
        <p className={`truncate ${cat.parentId ? "text-callout" : "text-callout font-medium"}`}>{cat.name}</p>
        <p className="truncate text-footnote text-ink-3">
          {count === 1 ? "1 receipt" : `${count} receipts`}
          {taxLabel && ` · ${taxLabel}`}
          {cat.archived && " · archived"}
        </p>
        {error && <p className="text-footnote text-bad">{error}</p>}
      </div>
      {!cat.archived && (
        <button type="button" className="btn-ghost size-9 min-h-9 p-0 text-ink-3" aria-label={`Edit ${cat.name}`} onClick={() => setEditing(true)}>
          <Pencil size={15} />
        </button>
      )}
      <button
        type="button"
        className="btn-ghost size-9 min-h-9 p-0 text-ink-3"
        aria-label={cat.archived ? `Restore ${cat.name}` : `Archive ${cat.name}`}
        title={cat.archived ? "Restore" : "Archive: hide it from the filing choices"}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await setCategoryArchived(cat.id, !cat.archived);
            if (!r.ok) setError(r.error);
          })
        }
      >
        {pending ? <Loader2 size={15} className="animate-spin" /> : cat.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
      </button>
    </div>
  );
}

export function AddCategory({ parentId, parentColor, taxOptions, label }: { parentId: string | null; parentColor?: string; taxOptions: TaxOption[]; label: string }) {
  const [open, setOpen] = useState(false);
  if (open) return <Editor parentId={parentId} parentColor={parentColor} taxOptions={taxOptions} onDone={() => setOpen(false)} />;
  return (
    <button type="button" className={`btn-ghost -ml-2 text-accent ${parentId ? "min-h-8 px-2 text-footnote" : "text-callout"}`} onClick={() => setOpen(true)}>
      <Plus size={parentId ? 14 : 16} /> {label}
    </button>
  );
}
