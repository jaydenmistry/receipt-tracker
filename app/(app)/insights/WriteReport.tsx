"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { writeReport } from "./actions";

/** Starts the job, then checks back until the new report shows up. */
export function WriteReport({ month, label, since }: { month: string; label: string; since: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [waitingFor, setWaitingFor] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  // Waiting until a report newer than the one shown when the button was pressed arrives.
  const waiting = waitingFor !== undefined && since === waitingFor;

  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => router.refresh(), 4000);
    const stop = setTimeout(() => setWaitingFor(undefined), 120_000);
    return () => {
      clearInterval(t);
      clearTimeout(stop);
    };
  }, [waiting, router]);
  return (
    <div>
      <button
        type="button"
        className="btn-ghost -ml-2 text-callout text-accent"
        disabled={pending || waiting}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await writeReport(month);
            if (r.ok) setWaitingFor(since);
            else setError(r.error);
          })
        }
      >
        {pending || waiting ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} {waiting ? "Claude is writing it…" : label}
      </button>
      {error && <p className="text-callout text-bad">{error}</p>}
    </div>
  );
}
