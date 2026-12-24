"use client";

import { Loader2, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Sheet } from "@/components/Sheet";
import { authClient } from "@/lib/client/auth-client";

/**
 * Asks first, and says what getting back in takes: someone whose phone was set
 * up with a code has no password, and may not have saved a fingerprint.
 */
export function SignOut({ wayBack, admin }: { wayBack: boolean; /** Who can make them a new code. */ admin: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  async function signOut() {
    setPending(true);
    await authClient.signOut().catch(() => {});
    // The offline copy of the Add page names household members.
    await caches?.delete("rt-pages").catch(() => false);
    router.replace("/login");
    router.refresh();
  }
  return (
    <>
      <button type="button" aria-haspopup="dialog" className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-body text-bad hover:bg-surface-2 active:bg-surface-2" onClick={() => setOpen(true)}>
        <LogOut size={19} aria-hidden /> Sign out
      </button>
      <Sheet
        open={open}
        onClose={() => !pending && setOpen(false)}
        title="Sign out on this device?"
        description={wayBack ? "Your receipts stay where they are. You’ll sign in again to see them here." : `You’d need a new code to get back in, because there’s no password or fingerprint saved for you. ${admin ?? "An admin"} can make one.`}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary h-auto min-h-12 py-2" disabled={pending} onClick={() => setOpen(false)}>
              Stay signed in
            </button>
            <button type="button" className="btn-danger h-auto min-h-12 py-2" disabled={pending} onClick={signOut}>
              {pending && <Loader2 size={17} className="animate-spin" aria-hidden />} Sign out
            </button>
          </div>
        }
      >
        {null}
      </Sheet>
    </>
  );
}
