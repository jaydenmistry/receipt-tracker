import { Lock } from "lucide-react";
import { initial } from "@/lib/format";
import { STATUS_LABELS } from "@/lib/review";

export function StatusBadge({ status }: { status: string }) {
  if (status === "filed") return null;
  const tone =
    status === "needs_review" ? "bg-warn-soft text-warn" : status === "failed" ? "bg-bad-soft text-bad" : "bg-accent-soft text-accent";
  return (
    <span className={`chip ${tone}`}>
      {status === "processing" && <span className="size-1.5 animate-pulse rounded-full bg-current" />}
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function RefundBadge() {
  return <span className="chip bg-good-soft text-good">Refund</span>;
}

export function PrivateBadge() {
  return (
    <span className="chip bg-surface-2 text-ink-2" title="Only visible to its owner">
      <Lock size={11} /> Private
    </span>
  );
}

export function Avatar({ name, color, size = 28 }: { name: string; color: string; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ backgroundColor: color, width: size, height: size, fontSize: Math.round(size * 0.55) }}
      title={name}
      role="img"
      aria-label={name}
    >
      {initial(name)}
    </span>
  );
}
