import { TriangleAlert } from "lucide-react";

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
    <div className="flex min-h-12 items-center justify-between gap-4 px-4 py-2.5">
      <span className="flex shrink-0 items-center gap-1.5 text-body">
        {label}
        {flag && <CheckFlag />}
      </span>
      <span className="min-w-0 text-right text-body text-ink-2">{children}</span>
    </div>
  );
}

/** An editing row: the label names the control, which sits on the right. */
export function FieldRow({ label, htmlFor, children, flag }: { label: string; htmlFor: string; children: React.ReactNode; flag?: boolean }) {
  return (
    <div className={`flex min-h-12 items-center gap-3 px-4 py-1.5 ${flag ? "bg-warn-soft/60" : ""}`}>
      <label htmlFor={htmlFor} className="flex w-28 shrink-0 items-center gap-1.5 text-body sm:w-36">
        {label}
        {flag && <CheckFlag />}
      </label>
      <div className="flex min-w-0 flex-1 justify-end">{children}</div>
    </div>
  );
}

/** The input look inside a FieldRow: quiet fill, right-aligned, full row height to tap. */
export const fieldInput =
  "w-full min-w-0 rounded-lg bg-surface-2 px-2.5 py-2 text-right text-body text-ink placeholder:text-ink-3 disabled:opacity-60 aria-invalid:outline-2 aria-invalid:outline-bad";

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
