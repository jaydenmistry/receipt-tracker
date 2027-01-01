import { Check } from "lucide-react";

export interface Step {
  title: string;
  detail?: React.ReactNode;
  /** done, where it is now, or still to come. */
  state: "done" | "now" | "next";
}

/** How far along it is, top to bottom. */
export function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol className="card px-4 py-4">
      {steps.map((s, i) => (
        <li key={s.title} aria-current={s.state === "now" ? "step" : undefined} className="relative flex gap-3.5 pb-5 last:pb-0">
          {i < steps.length - 1 && <span aria-hidden className={`absolute top-7 bottom-0 left-[0.8125rem] w-0.5 ${s.state === "done" ? "bg-accent" : "bg-line"}`} />}
          <span aria-hidden className={`relative flex size-7 shrink-0 items-center justify-center rounded-full ${s.state === "done" ? "bg-accent text-accent-ink" : s.state === "now" ? "border-2 border-accent bg-surface" : "border-2 border-line bg-surface"}`}>
            {s.state === "done" && <Check size={16} strokeWidth={3} />}
            {s.state === "now" && <span className="size-2.5 rounded-full bg-accent" />}
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            <p className={`text-body ${s.state === "next" ? "text-ink-2" : "font-medium"}`}>
              {s.title}
              {s.state === "done" && <span className="sr-only"> (done)</span>}
            </p>
            {s.detail && <div className="text-callout text-ink-2">{s.detail}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}
