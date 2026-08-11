"use client";

import { useRouter } from "next/navigation";
import { useRef } from "react";

/** A GET filter form that applies selects/dates as soon as they change. */
export function AutoSubmit({ children, className }: { children: React.ReactNode; className?: string }) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);

  function apply() {
    const form = ref.current;
    if (!form) return;
    const q = new URLSearchParams();
    for (const [k, v] of new FormData(form)) if (typeof v === "string" && v) q.set(k, v);
    router.replace(`${window.location.pathname}${q.size ? `?${q}` : ""}`, { scroll: false });
  }

  return (
    <form
      ref={ref}
      role="search"
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
      onChange={(e) => {
        if ((e.target as HTMLElement).dataset.autosubmit !== undefined) apply();
      }}
    >
      {children}
    </form>
  );
}
