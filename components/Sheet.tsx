"use client";

import { X } from "lucide-react";
import { animate, m, useMotionValue, useTransform } from "motion/react";
import { project, releaseVelocity, rubberband, type Sample } from "@/lib/client/gesture";
import { useOwnTouches } from "@/lib/client/own-touches";
import { useEffect, useId, useRef, useSyncExternalStore } from "react";

/**
 * A bottom sheet on phones, a centred dialog from 640px up. Built on <dialog>
 * (focus stays inside, Escape closes, the page behind is inert, focus goes back
 * to the button that opened it) with Motion for the physical part: the sheet
 * follows the finger 1:1 from its grabber, resists being pulled up, and on
 * release either settles back or is thrown closed, chosen from where the
 * gesture was heading and carrying the finger's speed into the spring.
 *
 * The parent owns `open`; every way of closing (drag, scrim, Escape, the close
 * button) calls `onClose`, and the sheet animates out when `open` turns false.
 */
export function Sheet({
  open,
  onClose,
  onHold,
  title,
  description,
  children,
  footer,
  tall = false,
}: {
  open: boolean;
  onClose: () => void;
  /** Set while something in it isn't saved: instead of closing it settles back, and this is told so it can ask (components/Unsaved). */
  onHold?: () => void;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  /** Pinned under the scrolling content: the sheet's actions. */
  footer?: React.ReactNode;
  /** At its full height from the start, so nothing in it moves when more comes in. */
  tall?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const grip = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  const wide = useMediaQuery("(min-width: 640px)");
  // Not Motion's useReducedMotion: it reads the real value on the client's first
  // render, so the panel's style would differ from the server's and fail hydration.
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");

  // Phone: y slides the sheet. Wide or reduced motion: a fade (and a small
  // scale on wide screens). The scrim follows whichever is in play.
  const y = useMotionValue(0);
  const fade = useMotionValue(0);
  const height = useRef(800);
  const slideScrim = useTransform(y, (v) => 1 - Math.min(1, Math.max(0, v / height.current)));
  const scale = useTransform(fade, [0, 1], [0.96, 1]);
  const slides = !wide && !reduce;

  const latest = useRef({ open, leave: onHold ?? onClose, holds: Boolean(onHold) });
  const scrimPress = useRef(false);
  useEffect(() => {
    latest.current = { open, leave: onHold ?? onClose, holds: Boolean(onHold) };
  });

  useEffect(() => {
    const d = dialog.current;
    const p = panel.current;
    if (!d || !p) return;
    if (open) {
      if (!d.open) {
        d.showModal();
        // Start on the title rather than Close, the first control: screen
        // readers announce the sheet, and no ring lands on a button nobody chose.
        heading.current?.focus({ preventScroll: true });
      }
      height.current = p.offsetHeight || 800;
      if (slides) {
        if (y.get() === 0 && fade.get() === 0) y.set(height.current);
        fade.set(1);
        animate(y, 0, { type: "spring", bounce: 0, duration: 0.4 });
      } else {
        y.set(0);
        animate(fade, 1, { duration: reduce ? 0.15 : 0.2, ease: [0.2, 0.8, 0.2, 1] });
      }
      return;
    }
    if (!d.open) return;
    // It may have grown since it opened, and all of it has to slide out.
    height.current = p.offsetHeight || height.current;
    const done = () => {
      if (!latest.current.open) {
        d.close();
        y.set(0);
        fade.set(0);
      }
    };
    if (slides) animate(y, height.current, { type: "spring", bounce: 0, duration: 0.3 }).then(done);
    else animate(fade, 0, { duration: 0.14 }).then(done);
  }, [open, slides, reduce, y, fade]);

  // Escape: let the parent close it, so the exit animates like any other close.
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    const cancel = (e: Event) => {
      // A file picker inside that was dismissed fires a bubbling "cancel" too: not ours.
      if (e.target !== d) return;
      e.preventDefault();
      latest.current.leave();
    };
    d.addEventListener("cancel", cancel);
    return () => d.removeEventListener("cancel", cancel);
  }, []);

  // Dragging from the grabber/header: 1:1 with the finger from where it
  // grabbed, rubber-banding above the open position, with a short history of
  // samples for the release velocity.
  const dragging = useRef<{ id: number; startY: number; from: number; samples: Sample[] } | null>(null);
  useOwnTouches(grip, () => dragging.current !== null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (!slides || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    y.stop();
    height.current = panel.current?.offsetHeight || height.current;
    dragging.current = { id: e.pointerId, startY: e.clientY, from: y.get(), samples: [{ t: e.timeStamp, v: e.clientY }] };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragging.current;
    if (!d || e.pointerId !== d.id) return;
    const next = d.from + (e.clientY - d.startY);
    y.set(next >= 0 ? next : rubberband(next, height.current));
    d.samples.push({ t: e.timeStamp, v: e.clientY });
    if (d.samples.length > 6) d.samples.shift();
  };
  const onPointerEnd = (e: React.PointerEvent) => {
    const d = dragging.current;
    if (!d || e.pointerId !== d.id) return;
    dragging.current = null;
    // A cancelled pointer (the browser took the gesture) isn't a throw: settle
    // by position alone. A release carries its speed, measured over the last
    // ~100ms so one jittery sample can't fling the sheet.
    const v = e.type === "pointerup" ? releaseVelocity(d.samples, e.timeStamp) : 0;
    // Where the sheet would come to rest if let go: Apple's momentum projection.
    const projected = y.get() + project(v);
    if (projected > height.current * 0.5) {
      if (latest.current.holds) animate(y, 0, { type: "spring", bounce: 0, duration: 0.35 });
      else animate(y, height.current, { type: "spring", bounce: 0, duration: 0.3, velocity: v });
      latest.current.leave();
    } else {
      animate(y, 0, { type: "spring", bounce: v < -200 ? 0.15 : 0, duration: 0.35, velocity: v });
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      // Clip, not hidden, which can still be scrolled: iPhones bring the title into view once it has the focus. It's below the screen then, on its way up, and the sheet would shoot past its place.
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-clip bg-transparent p-0 text-left text-ink backdrop:bg-transparent"
    >
      <m.div
        aria-hidden
        className="absolute inset-0 bg-scrim"
        style={{ opacity: slides ? slideScrim : fade }}
        // Only a tap that starts on the scrim closes: lifting the finger from the long press that opened this sheet doesn't.
        onPointerDown={() => (scrimPress.current = true)}
        onClick={() => {
          if (scrimPress.current) latest.current.leave();
          scrimPress.current = false;
        }}
      />
      <div className="pointer-events-none absolute inset-0 flex items-end justify-center sm:items-center sm:p-6">
        <m.div
          ref={panel}
          style={slides ? { y } : { opacity: fade, scale: wide && !reduce ? scale : 1 }}
          className={`pointer-events-auto flex max-h-[92dvh] w-full flex-col rounded-t-[var(--radius-sheet)] bg-surface shadow-[var(--shadow-sheet)] sm:max-h-[85dvh] sm:max-w-lg sm:rounded-[var(--radius-sheet)] ${tall ? "h-[92dvh] sm:h-[42rem]" : ""}`}
        >
          <div
            ref={grip}
            className="shrink-0 cursor-grab touch-none px-4 pt-2 select-none active:cursor-grabbing sm:cursor-auto sm:pt-4"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
          >
            <div aria-hidden className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-line sm:hidden" />
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1 pt-1.5">
                <h2 ref={heading} id={titleId} tabIndex={-1} className="text-headline outline-none">
                  {title}
                </h2>
                {description && (
                  <p id={descId} className="mt-0.5 text-footnote text-ink-2">
                    {description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => latest.current.leave()}
                onPointerDown={(e) => e.stopPropagation()}
                aria-label="Close"
                className="pressable -mr-1 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-2"
              >
                <span className="flex size-8 items-center justify-center rounded-full bg-surface-2">
                  <X size={18} aria-hidden />
                </span>
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-4">{children}</div>
          {footer && <div className="shrink-0 border-t border-line px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:pb-4">{footer}</div>}
          {!footer && <div className="shrink-0 pb-[env(safe-area-inset-bottom)] sm:pb-0" />}
        </m.div>
      </div>
    </dialog>
  );
}

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => matchMedia(query).matches,
    () => false,
  );
}
