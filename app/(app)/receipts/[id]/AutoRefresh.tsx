"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-render the server page every few seconds while Claude is working (stops after 5 minutes). */
export function AutoRefresh({ everyMs = 3000, maxMs = 300_000 }: { everyMs?: number; maxMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const started = Date.now();
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - started > maxMs) clearInterval(t);
      else router.refresh();
    }, everyMs);
    return () => clearInterval(t);
  }, [router, everyMs, maxMs]);
  return null;
}
