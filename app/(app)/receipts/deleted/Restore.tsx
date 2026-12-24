"use client";

import { Loader2, Undo2 } from "lucide-react";
import { useTransition } from "react";
import { toast } from "@/components/Toaster";
import { restoreReceipt } from "../actions";

export function Restore({ id, name }: { id: string; name: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn-secondary shrink-0"
      aria-label={`Bring back ${name}`}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await restoreReceipt(id).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
          toast(r.ok ? { message: `${name} is back` } : { message: r.error, tone: "error" });
        })
      }
    >
      {pending ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Undo2 size={16} aria-hidden />} Bring back
    </button>
  );
}
