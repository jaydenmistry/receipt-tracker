import { ChevronRight, type LucideIcon, TriangleAlert } from "lucide-react";
import Link from "next/link";

/** An inset grouped list (iOS Settings style): a small heading, rows in one card, an optional note under it. */
export function Group({ title, note, children, id }: { title?: React.ReactNode; note?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <section aria-labelledby={title ? id : undefined}>
      {title && (
        <h2 id={id} className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">
          {title}
        </h2>
      )}
      <div className="card divide-y divide-line overflow-hidden">{children}</div>
      {note && <div className="px-4 pt-1.5 text-footnote text-ink-2">{note}</div>}
    </section>
  );
}

/** Marks a value Claude wasn't sure about: an icon (not colour alone) and words for screen readers. */
export function CheckFlag() {
  return (
    <span className="inline-flex items-center text-warn" title="Check this">
      <TriangleAlert size={15} aria-hidden />
      <span className="sr-only"> (check this)</span>
    </span>
  );
}

/** A read-only row: label on the left, value on the right. */
export function Row({ label, children, flag }: { label: React.ReactNode; children: React.ReactNode; flag?: boolean }) {
  return (
    // Wraps at large text sizes: the value drops under its label instead of running off the card.
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-4 py-2.5">
      <span className="flex shrink-0 items-center gap-1.5 text-body">
        {label}
        {flag && <CheckFlag />}
      </span>
      <span className="ml-auto min-w-0 text-right text-body text-ink-2">{children}</span>
    </div>
  );
}

/** An editing row: the label names the control, which sits on the right. */
export function FieldRow({ label, htmlFor, children, flag }: { label: string; htmlFor: string; children: React.ReactNode; flag?: boolean }) {
  return (
    <div className={`flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5 ${flag ? "bg-warn-soft/60" : ""}`}>
      <label htmlFor={htmlFor} className="flex w-28 shrink-0 items-center gap-1.5 text-body sm:w-36">
        {label}
        {flag && <CheckFlag />}
      </label>
      <div className="flex min-w-0 flex-[1_1_8rem] justify-end">{children}</div>
    </div>
  );
}

/** The input look inside a FieldRow: quiet fill, right-aligned, full row height to tap. */
export const fieldInput =
  "w-full min-w-0 rounded-lg bg-surface-2 px-2.5 py-2 text-right text-body text-ink placeholder:text-ink-3 disabled:opacity-60 aria-invalid:outline-2 aria-invalid:outline-bad";
/** The same inside a sheet, where rows sit on a grey block. */
export const sheetInput = fieldInput.replace("bg-surface-2", "bg-surface");

/** An on/off switch: a checkbox with the switch role, 51×31 like iOS. */
export function Switch({ id, checked, onChange, disabled, label }: { id?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <span className="relative inline-flex h-[31px] w-[51px] shrink-0">
      <input
        id={id}
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="peer absolute inset-0 z-10 cursor-pointer appearance-none rounded-full disabled:cursor-not-allowed"
      />
      <span
        aria-hidden
        className="absolute inset-0 rounded-full bg-ink-3/45 transition-colors duration-200 peer-checked:bg-accent peer-disabled:opacity-50"
      />
      <span
        aria-hidden
        className="absolute top-[2px] left-[2px] size-[27px] rounded-full bg-white shadow-[0_2px_6px_rgb(0_0_0/0.18)] transition-transform duration-200 ease-(--ease-out-quick) peer-checked:translate-x-5"
      />
    </span>
  );
}

/** Icon tiles stay saturated in both themes, like iOS Settings; each keeps a white glyph above 4.5:1. */
const TILE = {
  blue: "bg-[#2563eb]",
  indigo: "bg-[#4f46e5]",
  teal: "bg-[#0f766e]",
  green: "bg-[#15803d]",
  orange: "bg-[#c2410c]",
  purple: "bg-[#7e22ce]",
  pink: "bg-[#be185d]",
  gray: "bg-[#6b7280]",
} as const;
export type Tile = keyof typeof TILE;

/** A row that opens another screen: icon tile, label (and a line of detail), a short value, a chevron. */
export function NavRow({
  href,
  icon: Icon,
  tile = "blue",
  label,
  detail,
  value,
  tone,
  badge,
}: {
  href: string;
  icon?: LucideIcon;
  tile?: Tile;
  label: string;
  detail?: React.ReactNode;
  value?: React.ReactNode;
  tone?: "warn" | "bad" | null;
  badge?: number;
}) {
  return (
    <Link href={href} data-nav="forward" className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-surface-2 active:bg-surface-2">
      {Icon && (
        <span className={`flex size-[30px] shrink-0 items-center justify-center rounded-lg text-white ${TILE[tile]}`}>
          <Icon size={18} strokeWidth={2.25} aria-hidden />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-body">{label}</span>
        {detail && (
          <span className={`flex items-center gap-1 truncate text-footnote ${tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : "text-ink-2"}`}>
            {tone && <TriangleAlert size={13} className="shrink-0" aria-hidden />}
            {detail}
          </span>
        )}
      </span>
      {value !== undefined && <span className="tnum shrink-0 text-body text-ink-2">{value}</span>}
      {badge ? (
        <span className="chip tnum shrink-0 bg-warn-soft text-warn">
          {badge}
          <span className="sr-only"> to check</span>
        </span>
      ) : null}
      <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
    </Link>
  );
}
