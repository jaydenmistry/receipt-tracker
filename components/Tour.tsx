"use client";

import { AnimatePresence, m } from "motion/react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { finishTour } from "@/app/(app)/tour-actions";

interface Stop {
  at: string;
  title: string;
  text: string;
  /** Which tab to point at. */
  tab: string;
}

const STOPS: (Stop & { edits?: boolean })[] = [
  { at: "/", tab: "/scan", title: "Add a receipt", text: "Tap the camera and take a picture of the receipt. That’s it.", edits: true },
  { at: "/receipts", tab: "/receipts", title: "Receipts", text: "Everything the family has saved is here." },
  { at: "/review", tab: "/receipts", title: "Questions", text: "If a receipt is hard to read, we’ll ask you one thing about it.", edits: true },
  { at: "/payback", tab: "/more", title: "Paying back", text: "See what you owe, and mark it paid. It’s under More." },
];

/**
 * Four sentences over the real screens, once per person. Not a dialog: the app
 * underneath keeps working, and a page that fails to load doesn't hold it up.
 */
export function Tour({ canEdit, onPoint }: { canEdit: boolean; onPoint: (tab: string | null) => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const stops = STOPS.filter((s) => canEdit || !s.edits);
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const stop = stops[step]!;
  // It starts on Home: signing in, or "Show it again". Opened somewhere else first (a shared photo, say), it waits.
  const [started, setStarted] = useState(false);
  if (!started && pathname === "/") setStarted(true);
  const shown = open && started;

  useEffect(() => {
    onPoint(shown ? stop.tab : null);
    if (shown) heading.current?.focus({ preventScroll: true });
    return () => onPoint(null);
  }, [shown, stop.tab, step, onPoint]);

  function finish() {
    setOpen(false);
    void finishTour().catch(() => {}); // it shows again next time, which is fine
    router.push("/");
  }
  function next() {
    const to = stops[step + 1];
    if (!to) return finish();
    setStep(step + 1);
    router.push(to.at);
  }

  return (
    <AnimatePresence>
      {shown && (
        <m.section
          key="tour"
          aria-label="Short tour"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ type: "spring", bounce: 0, duration: 0.4 }}
          className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-50 mx-auto max-w-md rounded-3xl bg-surface p-5 shadow-[var(--shadow-sheet)] ring-1 ring-[var(--hairline)] lg:right-6 lg:bottom-6 lg:left-auto lg:w-96"
        >
          <h2 ref={heading} tabIndex={-1} className="text-title outline-none">
            {stop.title}
          </h2>
          <p className="mt-1 text-body text-ink-2">{stop.text}</p>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="flex flex-1 gap-1.5" role="img" aria-label={`${step + 1} of ${stops.length}`}>
              {stops.map((s, i) => (
                <span key={s.at} className={`size-2 rounded-full ${i === step ? "bg-accent" : "bg-line"}`} />
              ))}
            </span>
            {step < stops.length - 1 && (
              <button type="button" className="btn-ghost h-12 px-4 text-body" onClick={finish}>
                Skip
              </button>
            )}
            <button type="button" className="btn-primary h-12 min-w-28 text-body" onClick={next}>
              {step < stops.length - 1 ? "Next" : "Done"}
            </button>
          </div>
        </m.section>
      )}
    </AnimatePresence>
  );
}
