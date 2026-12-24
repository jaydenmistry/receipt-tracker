"use client";

import { AnimatePresence, m } from "motion/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useBusy } from "@/lib/client/busy";
import { buzz } from "@/lib/client/haptics";

interface Toast {
  id: number;
  message: string;
  /** One action, usually Undo. */
  action?: { label: string; run: () => void };
  tone?: "default" | "error";
  /** Nothing happened that's worth a buzz. */
  quiet?: boolean;
  /** News, not an answer to a tap: it waits for the one that's showing, which may have an Undo. */
  polite?: boolean;
}

// One toast at a time: a new one replaces the last. The store lives in the
// module, so a toast raised just before navigating (delete, then back to the
// list) survives the navigation.
let current: Toast | null = null;
let next: Omit<Toast, "id"> | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function toast(t: Omit<Toast, "id">): number {
  if (t.polite && current) {
    next = t;
    return 0;
  }
  current = { ...t, id: nextId++ };
  if (!t.quiet) buzz(t.tone === "error" ? "wrong" : "done");
  emit();
  return current.id;
}

export function dismissToast(id?: number) {
  if (!current || (id !== undefined && current.id !== id)) return;
  current = null;
  emit();
  if (!next) return;
  const t = next;
  next = null;
  toast(t);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Bottom of the screen, above the tab bar. Stays while hovered or focused. */
export function Toaster() {
  const t = useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
  // Held while a pointer or focus is on it. Tied to the toast's id: a toast
  // dismissed under the finger never sees pointerleave, and the next one
  // must still time out.
  const [heldId, setHeldId] = useState<number | null>(null);
  const held = t !== null && heldId === t.id;
  const setHeld = (on: boolean) => setHeldId(on && t ? t.id : null);
  const box = useRef<HTMLDivElement>(null);
  useBusy(Boolean(t?.action)); // an Undo that's still there to take

  useEffect(() => {
    if (!t || held) return;
    const timer = setTimeout(() => dismissToast(t.id), t.action ? 7000 : 4000);
    return () => clearTimeout(timer);
  }, [t, held]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+4.25rem)] z-50 flex justify-center px-4 lg:bottom-6 lg:pl-64"
    >
      <AnimatePresence initial={false}>
        {t && (
          <m.div
            key={t.id}
            ref={box}
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: { type: "spring", bounce: 0, duration: 0.35 } }}
            exit={{ opacity: 0, y: 8, transition: { duration: 0.15 } }}
            onPointerEnter={() => setHeld(true)}
            onPointerLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)}
            onBlur={(e) => !box.current?.contains(e.relatedTarget as Node) && setHeld(false)}
            className={`pointer-events-auto flex min-h-12 w-full max-w-md items-center gap-3 rounded-2xl bg-surface py-1.5 pr-1.5 pl-4 text-callout shadow-[var(--shadow-float)] ring-1 ring-[var(--hairline)] ${t.tone === "error" ? "text-bad" : "text-ink"}`}
          >
            <p className="min-w-0 flex-1">{t.message}</p>
            {t.action && (
              <button
                type="button"
                className="pressable min-h-11 shrink-0 rounded-xl px-3.5 font-semibold text-accent"
                onClick={() => {
                  dismissToast(t.id);
                  t.action?.run();
                }}
              >
                {t.action.label}
              </button>
            )}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
