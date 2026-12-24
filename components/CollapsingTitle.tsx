"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/**
 * iOS-style large title: once the page's big title scrolls up under the top
 * edge, a compact bar fades in there, translucent, with the title small and
 * centred and the back link on the left. The bar is sticky and overlaps the
 * page (negative margin), so it takes no room while hidden.
 */
export function CollapsingTitle({
  title,
  back,
  leading,
  trailing,
  children,
}: {
  title: string;
  /** `beside`: on a wide screen that page is there already, next to this one. */
  back?: { href: string; label: string; beside?: boolean };
  /** Replaces the back link, e.g. Cancel while editing. */
  leading?: React.ReactNode;
  /** The page's main action (Edit, Done), repeated here once the header scrolls away. */
  trailing?: React.ReactNode;
  children: React.ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const el = end.current;
    if (!el || !bar.current) return;
    // The bar is 44px plus the top safe area (it is laid out even while
    // hidden); the large header counts as gone once its end passes under it.
    const height = bar.current.offsetHeight;
    const io = new IntersectionObserver(([e]) => setCompact(!!e && !e.isIntersecting && e.boundingClientRect.top < height), {
      rootMargin: `-${height}px 0px 0px 0px`,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <>
      <div
        ref={bar}
        inert={!compact}
        aria-hidden={!compact}
        className={`material sticky top-0 z-30 -mb-[calc(env(safe-area-inset-top)+2.75rem)] pt-[env(safe-area-inset-top)] shadow-[0_1px_0_var(--hairline)] transition-opacity duration-200 ${
          compact ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <div className="mx-auto grid h-11 max-w-5xl grid-cols-[1fr_auto_1fr] items-center gap-2 px-2 sm:px-4">
          <div className="min-w-0">
            {leading ??
              (back && (
              <Link href={back.href} data-nav="back" className={`pressable inline-flex min-h-11 max-w-full items-center gap-0.5 rounded-lg pr-2 text-body text-accent ${back.href === "/more" ? "lg:hidden" : back.beside ? "desk:hidden" : ""}`}>
                <ChevronLeft size={24} className="shrink-0" aria-hidden />
                <span className="truncate">{back.label}</span>
              </Link>
              ))}
          </div>
          {/* The page's h1 stays the heading; this copy is visual only. */}
          <p className="max-w-[55vw] truncate text-headline lg:max-w-md" aria-hidden>
            {title}
          </p>
          <div className="flex min-w-0 justify-end">{trailing}</div>
        </div>
      </div>
      {children}
      <div ref={end} aria-hidden />
    </>
  );
}
