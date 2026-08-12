"use client";

import { Check, Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { approveReceipt } from "../receipts/actions";

export function QuickApprove({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <button
      type="button"
      className="btn-primary min-h-9 flex-1 px-3 text-sm"
      disabled={pending}
      title={error ?? undefined}
      onClick={() =>
        start(async () => {
          const r = await approveReceipt(id);
          if (!r.ok) setError(r.error);
        })
      }
    >
      {pending ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} {error ? "Open to fix" : "Looks right"}
    </button>
  );
}
