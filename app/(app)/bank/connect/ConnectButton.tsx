"use client";

import { ExternalLink, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "@/components/Toaster";
import { goToBank } from "./actions";

/** Leaves for Plaid's page. With `again`, to sign in once more at a bank that's here already. */
export function ConnectButton({ again, forRefunds = false, label = "Continue to Plaid", className = "btn-primary h-auto min-h-12 w-full py-2 text-body" }: { again?: string; /** They only want refunds noticed. */ forRefunds?: boolean; label?: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const r = await goToBank(again, forRefunds).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
        if (r.ok) return window.location.assign(r.url); // stays busy until the page is gone
        setBusy(false);
        toast({ message: r.error, tone: "error" });
      }}
    >
      {busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <ExternalLink size={18} aria-hidden />} {label}
    </button>
  );
}
