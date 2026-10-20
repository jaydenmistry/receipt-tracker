"use client";

import type { LucideIcon } from "lucide-react";
import { animate, m, useMotionValue, useTransform, type MotionValue } from "motion/react";
import { useEffect, useRef } from "react";

export interface SwipeAction {
  label: string;
  icon: LucideIcon;
  tone: "bad" | "accent";
  run: () => void;
  /** Destructive actions slide the row away; others spring it back. */
  removes?: boolean;
}

const SLOP = 10; // px before a touch counts as a swipe, either way
const OPEN = 88; // width of a revealed action
const LONG_PRESS = 480;

// Only one row stays open: opening another closes it.
let closeOpenRow: (() => void) | null = null;

const project = (v: number) => ((v / 1000) * 0.998) / (1 - 0.998);
const rubberband = (over: number, dim: number) => {
  const a = Math.abs(over);
  return Math.sign(over) * ((a * dim * 0.55) / (dim + 0.55 * a));
};

/**
 * A list row with iOS-style swipe actions, for touch: swipe right for
 * `leading`, left for `trailing`. A short swipe opens the row to show the
 * action's button; a long or fast one runs it straight away. A long press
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

  const g = useRef<{
    id: number;
    x0: number;
    y0: number;
    from: number;
    mode: "pending" | "swipe" | "scroll";
    samples: { t: number; x: number }[];
    armed: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const close = () => animate(x, 0, { type: "spring", bounce: 0, duration: 0.3 });
  useEffect(
    () => () => {
      if (pressTimer.current) clearTimeout(pressTimer.current);
    },
    [],
  );

  const settle = (target: number, velocity: number, bounce = 0) => {
    if (target !== 0) {
      if (closeOpenRow && closeOpenRow !== close) closeOpenRow();
      closeOpenRow = close;
    }
    return animate(x, target, { type: "spring", bounce, duration: 0.35, velocity });
  };

  const run = (a: SwipeAction, velocity = 0) => {
    const width = row.current?.offsetWidth ?? 400;
    if (a.removes) animate(x, a === trailing ? -width : width, { type: "spring", bounce: 0, duration: 0.25, velocity }).then(a.run);
    else {
      settle(0, velocity);
      a.run();
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" || !e.isPrimary) return;
    x.stop();
    suppressClick.current = false;
    g.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, from: x.get(), mode: "pending", samples: [{ t: e.timeStamp, x: e.clientX }], armed: false };
    if (onMenu) {
      pressTimer.current = setTimeout(() => {
        if (g.current?.mode !== "pending") return;
        g.current = null;
        suppressClick.current = true;
        navigator.vibrate?.(10);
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
    const width = row.current?.offsetWidth ?? 400;
    let next = s.from + (e.clientX - s.x0);
    // No action on a side: resist instead of revealing an empty strip.
    if (next > 0 && !leading) next = rubberband(next, width);
    if (next < 0 && !trailing) next = rubberband(next, width);
    x.set(next);
    s.samples.push({ t: e.timeStamp, x: e.clientX });
    if (s.samples.length > 6) s.samples.shift();
    const armed = Math.abs(next) > width * 0.55;
    if (armed !== s.armed) {
      s.armed = armed;
      navigator.vibrate?.(8);
    }
  };

  const onPointerEnd = (e: React.PointerEvent) => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    const s = g.current;
    if (!s || e.pointerId !== s.id) return;
    g.current = null;
    if (s.mode !== "swipe") return;
    suppressClick.current = true;
    let v = 0;
    if (e.type === "pointerup") {
      const recent = s.samples.filter((p) => e.timeStamp - p.t < 120);
      const first = recent[0];
      const last = s.samples[s.samples.length - 1];
      if (first && last && last.t - first.t >= 24) v = ((last.x - first.x) / (last.t - first.t)) * 1000;
    }
    const width = row.current?.offsetWidth ?? 400;
    const at = x.get();
    const projected = at + project(v);
    if (trailing && at < 0 && projected < -width * 0.55) return run(trailing, v);
    if (leading && at > 0 && projected > width * 0.55) return run(leading, v);
    if (trailing && projected < -OPEN / 2) return settle(-OPEN, v, Math.abs(v) > 300 ? 0.15 : 0);
    if (leading && projected > OPEN / 2) return settle(OPEN, v, Math.abs(v) > 300 ? 0.15 : 0);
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
      {leading && <ActionStrip action={leading} side="leading" shown={leadingShown} shift={leadingShift} onRun={() => run(leading)} />}
      {trailing && <ActionStrip action={trailing} side="trailing" shown={trailingShown} shift={trailingShift} onRun={() => run(trailing)} />}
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
  onRun,
}: {
  action: SwipeAction;
  side: "leading" | "trailing";
  shown: MotionValue<number>;
  shift: MotionValue<number>;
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
        <Icon size={20} aria-hidden />
        {action.label}
      </m.button>
    </m.div>
  );
}
