"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { animate, m, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useTransition } from "react";
import { SLOP, project, releaseVelocity, rubberband, type Sample } from "@/lib/client/gesture";
import { useOwnTouches } from "@/lib/client/own-touches";

/**
 * Home's hero card, paged by month: ‹ December › buttons, or on touch a swipe
 * across the card. The content follows the finger out, the next month's
 * figures load, and they slide in from the side the swipe came from.
 */
export function MonthHero({
  month,
  label,
  prev,
  next,
  children,
}: {
  month: string;
  label: string;
  prev: { href: string; label: string };
  next: { href: string; label: string } | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const reduce = useReducedMotion() ?? false;
  const [pending, start] = useTransition();
  const card = useRef<HTMLElement>(null);
  const x = useMotionValue(0);
  const width = useRef(360);
  const opacity = useTransform(x, (v) => 1 - Math.min(0.75, Math.abs(v) / width.current));
  const g = useRef<{ id: number; x0: number; y0: number; mode: "pending" | "drag" | "scroll"; samples: Sample[] } | null>(null);
  useOwnTouches(card, () => g.current?.mode === "drag");
  const dir = useRef<1 | -1 | 0>(0);
  const shown = useRef(month);

  useEffect(() => {
    router.prefetch(prev.href);
    if (next) router.prefetch(next.href);
  }, [router, prev.href, next]);

  // The new month arrived: slide it in from the side the old one left by.
  useLayoutEffect(() => {
    if (shown.current === month) return;
    shown.current = month;
    const from = dir.current;
    dir.current = 0;
    if (reduce || !from) return void x.set(0);
    x.set(from * width.current * 0.35);
    animate(x, 0, { type: "spring", bounce: 0, duration: 0.35 });
  }, [month, reduce, x]);

  /** -1 for the previous month, 1 for the next. */
  const go = (to: 1 | -1, velocity = 0) => {
    const target = to === 1 ? next : prev;
    if (!target) return;
    width.current = card.current?.offsetWidth ?? width.current;
    dir.current = to;
    const nav = () => start(() => router.push(target.href, { scroll: false }));
    if (reduce) return nav();
    animate(x, -to * width.current * 0.5, { type: "spring", bounce: 0, duration: 0.25, velocity });
    nav();
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" || g.current) return;
    x.stop();
    width.current = card.current?.offsetWidth ?? width.current;
    g.current = { id: e.pointerId, x0: e.clientX - x.get(), y0: e.clientY, mode: "pending", samples: [{ t: e.timeStamp, v: e.clientX }] };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || e.pointerId !== s.id || s.mode === "scroll") return;
    if (s.mode === "pending") {
      const dx = e.clientX - s.x0 - x.get();
      const dy = e.clientY - s.y0;
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      if (Math.abs(dy) > Math.abs(dx)) return void (s.mode = "scroll");
      s.mode = "drag";
      s.x0 += Math.sign(dx) * SLOP;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    let v = e.clientX - s.x0;
    if (v < 0 && !next) v = rubberband(v, width.current); // no future months
    x.set(v);
    s.samples.push({ t: e.timeStamp, v: e.clientX });
    if (s.samples.length > 6) s.samples.shift();
  };
  const onPointerEnd = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || e.pointerId !== s.id) return;
    g.current = null;
    if (s.mode !== "drag") return;
    const v = e.type === "pointerup" ? releaseVelocity(s.samples, e.timeStamp) : 0;
    const projected = x.get() + project(v, 0.99);
    if (projected > width.current * 0.25) return go(-1, v);
    if (projected < -width.current * 0.25 && next) return go(1, v);
    animate(x, 0, { type: "spring", bounce: 0, duration: 0.35, velocity: v });
  };

  return (
    <section
      ref={card}
      aria-label={`Spending in ${label}`}
      aria-busy={pending}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      className="card touch-pan-y overflow-hidden p-2 pb-5 select-none"
    >
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => go(-1)} aria-label={`Previous month, ${prev.label}`} className="pressable flex size-11 items-center justify-center rounded-full text-accent">
          <ChevronLeft size={22} aria-hidden />
        </button>
        <m.h2 style={{ x, opacity }} className="text-headline" aria-live="polite">
          {label}
        </m.h2>
        <button
          type="button"
          onClick={() => go(1)}
          disabled={!next}
          aria-label={next ? `Next month, ${next.label}` : "No later months"}
          className="pressable flex size-11 items-center justify-center rounded-full text-accent disabled:text-ink-3 disabled:opacity-40"
        >
          <ChevronRight size={22} aria-hidden />
        </button>
      </div>
      <m.div style={{ x, opacity }} className={`px-3 transition-[filter] duration-300 ${pending ? "saturate-50" : ""}`}>
        {children}
      </m.div>
    </section>
  );
}

/** Spent against the month's budget as a ring, with the numbers in words beside it. */
export function BudgetRing({ spent, budget }: { spent: number; budget: number }) {
  const pct = budget > 0 ? spent / budget : 0;
  const r = 26;
  const c = 2 * Math.PI * r;
  const tone = pct > 1 ? "text-bad" : pct >= 0.8 ? "text-warn" : "text-accent";
  return (
    <svg viewBox="0 0 64 64" className={`size-16 shrink-0 -rotate-90 ${tone}`} aria-hidden>
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="7" className="stroke-current opacity-15" />
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="7" strokeLinecap="round" className="stroke-current" strokeDasharray={`${Math.min(1, pct) * c} ${c}`} />
    </svg>
  );
}
