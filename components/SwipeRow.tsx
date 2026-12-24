"use client";

import type { LucideIcon } from "lucide-react";
import { animate, m, useMotionValue, useTransform, type MotionValue } from "motion/react";
import { useEffect, useRef } from "react";
import { ACT_AT, ignoreRelease, releaseVelocity, rowSwipe, rubberband, SLOP, type Sample } from "@/lib/client/gesture";
import { buzz } from "@/lib/client/haptics";
import { useOwnTouches } from "@/lib/client/own-touches";

export interface SwipeAction {
  label: string;
  icon: LucideIcon;
  tone: "bad" | "accent";
  run: () => void;
  /** Destructive actions slide the row away; others spring it back. */
  removes?: boolean;
}

const OPEN = 88; // width of a revealed action
const LONG_PRESS = 480;

// Only one row stays open: opening another closes it.
let closeOpenRow: (() => void) | null = null;

/**
 * A list row with iOS-style swipe actions, for touch: swipe right for
 * `leading`, left for `trailing`. A swipe opens the row to show the action's
 * button, however fast; dragging the row most of the way across runs it, and
 * the icon grows once letting go would. A long press
 * calls `onMenu` (the same actions, as a sheet). Mouse and keyboard users get
 * the actions as buttons from the list itself, not from here.
 */
export function SwipeRow({
  children,
  leading,
  trailing,
  onMenu,
}: {
  children: React.ReactNode;
  leading?: SwipeAction;
  trailing?: SwipeAction;
  onMenu?: () => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const leadingShown = useTransform(x, (v): number => (v > 0 ? 1 : 0));
  const trailingShown = useTransform(x, (v): number => (v < 0 ? 1 : 0));
  // The revealed label rides with the row's edge once the swipe goes past it.
  const leadingShift = useTransform(x, (v) => Math.max(0, v - OPEN));
  const trailingShift = useTransform(x, (v) => Math.min(0, v + OPEN));
  const width = useRef(400);
  const grown = useTransform(x, (v): number => (Math.abs(v) >= width.current * ACT_AT ? 1.3 : 1));

  const g = useRef<{
    id: number;
    x0: number;
    y0: number;
    from: number;
    mode: "pending" | "swipe" | "scroll";
    samples: Sample[];
    armed: boolean;
  } | null>(null);
  useOwnTouches(row, () => g.current?.mode === "swipe");
  const suppressClick = useRef(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // While open, like Mail: a tap anywhere else or a scroll closes the row.
  const unwatch = useRef<(() => void) | null>(null);
  const close = () => {
    unwatch.current?.();
    return animate(x, 0, { type: "spring", bounce: 0, duration: 0.3 });
  };
  const watchOutside = () => {
    if (unwatch.current) return;
    const onDown = (ev: PointerEvent) => {
      if (!row.current?.contains(ev.target as Node)) close();
    };
    const onScroll = () => close();
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    unwatch.current = () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("scroll", onScroll, true);
      unwatch.current = null;
    };
  };
  useEffect(
    () => () => {
      if (pressTimer.current) clearTimeout(pressTimer.current);
      unwatch.current?.();
    },
    [],
  );

  const settle = (target: number, velocity: number, bounce = 0) => {
    if (target !== 0) {
      if (closeOpenRow && closeOpenRow !== close) closeOpenRow();
      closeOpenRow = close;
      watchOutside();
    } else unwatch.current?.();
    return animate(x, target, { type: "spring", bounce, duration: 0.35, velocity });
  };

  const run = (a: SwipeAction, velocity = 0) => {
    if (a.removes) animate(x, a === trailing ? -width.current : width.current, { type: "spring", bounce: 0, duration: 0.25, velocity }).then(a.run);
    else {
      settle(0, velocity);
      a.run();
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" || !e.isPrimary) return;
    x.stop();
    width.current = row.current?.offsetWidth ?? width.current;
    suppressClick.current = false;
    g.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, from: x.get(), mode: "pending", samples: [{ t: e.timeStamp, v: e.clientX }], armed: false };
    if (onMenu) {
      pressTimer.current = setTimeout(() => {
        if (g.current?.mode !== "pending") return;
        g.current = null;
        suppressClick.current = true;
        ignoreRelease();
        buzz("tick");
        onMenu();
      }, LONG_PRESS);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (s.mode === "pending") {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      if (pressTimer.current) clearTimeout(pressTimer.current);
      if (Math.abs(dy) >= Math.abs(dx)) {
        s.mode = "scroll";
        return;
      }
      s.mode = "swipe";
      s.x0 += Math.sign(dx) * SLOP; // no jump: track from where the swipe began
      row.current?.setPointerCapture(e.pointerId);
    }
    if (s.mode !== "swipe") return;
    let next = s.from + (e.clientX - s.x0);
    // No action on a side: resist instead of revealing an empty strip.
    if (next > 0 && !leading) next = rubberband(next, width.current);
    if (next < 0 && !trailing) next = rubberband(next, width.current);
    x.set(next);
    s.samples.push({ t: e.timeStamp, v: e.clientX });
    if (s.samples.length > 6) s.samples.shift();
    const armed = Math.abs(next) >= width.current * ACT_AT && Boolean(next > 0 ? leading : trailing);
    if (armed !== s.armed) {
      s.armed = armed;
      buzz("tick");
    }
  };

  const onPointerEnd = (e: React.PointerEvent) => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    const s = g.current;
    if (!s || e.pointerId !== s.id) return;
    g.current = null;
    if (s.mode !== "swipe") return;
    suppressClick.current = true;
    const v = e.type === "pointerup" ? releaseVelocity(s.samples, e.timeStamp) : 0;
    const does = rowSwipe(x.get(), v, width.current, OPEN, { leading: Boolean(leading), trailing: Boolean(trailing) });
    if (does === "trailing") return run(trailing!, v);
    if (does === "leading") return run(leading!, v);
    if (does === "open-trailing") return settle(-OPEN, v, Math.abs(v) > 300 ? 0.15 : 0);
    if (does === "open-leading") return settle(OPEN, v, Math.abs(v) > 300 ? 0.15 : 0);
    settle(0, v);
  };

  return (
    <div
      ref={row}
      className="relative touch-pan-y overflow-hidden select-none [-webkit-touch-callout:none]"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onContextMenu={(e) => {
        // Android raises the link menu on a long press; ours replaces it. A mouse keeps the browser's.
        if (g.current || suppressClick.current) e.preventDefault();
      }}
      onClickCapture={(e) => {
        // A swipe or long press isn't a tap, and tapping an open row closes it.
        if ((e.target as Element).closest("[data-swipe-action]")) return;
        if (suppressClick.current || x.get() !== 0) {
          e.preventDefault();
          e.stopPropagation();
          suppressClick.current = false;
          if (x.get() !== 0) settle(0, 0);
        }
      }}
    >
      {leading && <ActionStrip action={leading} side="leading" shown={leadingShown} shift={leadingShift} grown={grown} onRun={() => run(leading)} />}
      {trailing && <ActionStrip action={trailing} side="trailing" shown={trailingShown} shift={trailingShift} grown={grown} onRun={() => run(trailing)} />}
      <m.div style={{ x }} className="relative bg-surface">
        {children}
      </m.div>
    </div>
  );
}

function ActionStrip({
  action,
  side,
  shown,
  shift,
  grown,
  onRun,
}: {
  action: SwipeAction;
  side: "leading" | "trailing";
  shown: MotionValue<number>;
  shift: MotionValue<number>;
  /** The icon's size: larger once letting go would run it. */
  grown: MotionValue<number>;
  onRun: () => void;
}) {
  const Icon = action.icon;
  return (
    // Gesture-only: the same actions are buttons in the list for keyboards and screen readers.
    <m.div
      aria-hidden
      style={{ opacity: shown }}
      className={`absolute inset-0 flex ${side === "leading" ? "justify-start" : "justify-end"} ${action.tone === "bad" ? "bg-bad text-surface" : "bg-accent text-accent-ink"}`}
    >
      <m.button
        type="button"
        tabIndex={-1}
        data-swipe-action
        onClick={(e) => {
          e.stopPropagation();
          onRun();
        }}
        style={{ x: shift }}
        className="flex h-full w-[88px] flex-col items-center justify-center gap-1 text-caption font-medium"
      >
        <m.span style={{ scale: grown }} className="transition-transform duration-150">
          <Icon size={20} aria-hidden />
        </m.span>
        {action.label}
      </m.button>
    </m.div>
  );
}
