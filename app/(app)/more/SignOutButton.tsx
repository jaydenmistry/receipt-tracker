"use client";

import { Loader2, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/client/auth-client";

export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      className="flex min-h-12 w-full items-center justify-center gap-2 px-4 text-body text-bad hover:bg-surface-2 active:bg-surface-2 disabled:opacity-60"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await authClient.signOut().catch(() => {});
        // The offline copy of the Scan page names household members.
        await caches?.delete("rt-pages").catch(() => false);
        router.replace("/login");
        router.refresh();
      }}
    >
      {pending ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <LogOut size={18} aria-hidden />} Sign out
    </button>
  );
}
