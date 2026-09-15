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
      className="btn-secondary w-full text-bad"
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
      {pending ? <Loader2 size={18} className="animate-spin" /> : <LogOut size={18} />} Sign out
    </button>
  );
}
