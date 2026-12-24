"use client";

import { Building2, ChevronRight, Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { ConnectButton } from "@/app/(app)/bank/connect/ConnectButton";
import { endConnection } from "@/app/(app)/bank/connect/actions";
import { Group, NavRow } from "@/components/Grouped";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";

export interface Connection {
  id: string;
  bank: string;
  status: "setup" | "ok" | "login";
  detail: string;
  accounts: string[];
}

/** The banks this person connected: how each is doing, signing in again, and ending it. */
export function BankConnections({ connections }: { connections: Connection[] }) {
  const [shown, setShown] = useState<Connection | null>(null);
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <Group title="Connected banks" id="g-banks" note="New charges come in a few times a day. Only you see this list.">
        {connections.map((c) => (
          <button key={c.id} type="button" aria-haspopup="dialog" className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-surface-2 active:bg-surface-2" onClick={() => (setShown(c), setSure(false), setOpen(true))}>
            <Building2 size={20} className="shrink-0 text-ink-2" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body">{c.bank}</span>
              <span className={`block text-footnote ${c.status === "ok" ? "text-ink-2" : "text-warn"}`}>{c.detail}</span>
            </span>
            <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
          </button>
        ))}
        <NavRow href="/bank/connect" label={connections.length ? "Connect another bank" : "Connect a bank"} />
      </Group>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={shown?.bank ?? ""}
        description={shown?.detail}
        footer={
          shown && sure ? (
            <div className="flex gap-2">
              <button type="button" className="btn-secondary h-auto min-h-12 flex-1 py-2" onClick={() => setSure(false)}>
                Keep it
              </button>
              <button
                type="button"
                className="btn-danger h-auto min-h-12 flex-1 py-2"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await endConnection(shown.id).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
                    setOpen(false);
                    toast(r.ok ? { message: `${shown.bank} disconnected` } : { message: r.error, tone: "error" });
                  })
                }
              >
                {pending && <Loader2 size={16} className="animate-spin" aria-hidden />} Disconnect
              </button>
            </div>
          ) : (
            shown && (
              <div className="space-y-2">
                {shown.status !== "setup" && <ConnectButton again={shown.id} label="Sign in to the bank again" className={`${shown.status === "login" ? "btn-primary" : "btn-secondary"} h-auto min-h-12 w-full py-2`} />}
                <button type="button" className="btn-secondary h-auto min-h-12 w-full py-2 text-bad" onClick={() => setSure(true)}>
                  Disconnect
                </button>
              </div>
            )
          )
        }
      >
        {shown && (
          <div className="space-y-3 text-callout text-ink-2">
            {shown.accounts.length > 0 && <p>Brings in: {shown.accounts.join(", ")}.</p>}
            {sure && <p>Plaid loses access to this bank, and no new charges come in. The ones already here stay. On Plaid’s free plan each connection counts for good, so connecting again uses up another one.</p>}
          </div>
        )}
      </Sheet>
    </>
  );
}
