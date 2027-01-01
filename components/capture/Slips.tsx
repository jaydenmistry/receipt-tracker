"use client";

import { TriangleAlert } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useEffect, useRef } from "react";
import { DrawnCheck } from "@/components/DrawnCheck";
import { buzz } from "@/lib/client/haptics";
import { formatDate, money, plural } from "@/lib/format";
import type { ReceiptStatus } from "@/lib/receipts/queries";

/** The paper comes out in three pushes, like a till's printer. */
const PUSHES = { y: ["-100%", "-64%", "-64%", "-30%", "-30%", "0%"] };
const OUT = { duration: 0.7, times: [0, 0.24, 0.34, 0.58, 0.68, 1], ease: [0.3, 0, 0.2, 1] as const };
/** How long one stays to be read, and how long when others are waiting behind it. */
const STAY = 2100;
const HURRY = 1150;

/** A torn lower edge. */
const TEETH = 14;
const TORN = `polygon(0 0, 100% 0, ${Array.from({ length: TEETH + 1 }, (_, i) => `${100 - (i * 100) / TEETH}% ${i % 2 ? "calc(100% - 7px)" : "100%"}`).join(", ")})`;

/** While they still have the paper in hand, "Hard to read" is the useful thing to know. */
const outcome = (s: ReceiptStatus) => (s.back ? (s.back.asksWhich ? "Which return is it for?" : s.back.droppedOn ? "Dropped off" : "Added to your returns") : s.status === "filed" ? "Filed" : s.status === "failed" ? "Couldn’t be read" : s.retake ? "Hard to read" : "Something to check");

/**
 * The moment a receipt files itself. While any are being read, paper feeds
 * through the slot. As each one is done it's printed (the store, the total, a
 * check mark that draws itself) and drops onto the list below. The same
 * printer as pulling down to refresh (components/PullToRefresh).
 */
export function Slips({ reading, fresh, onPrinted }: { reading: number; fresh: ReceiptStatus[]; /** It dropped: the list can show it now. */ onPrinted: (id: string) => void }) {
  const now = fresh[0];
  const more = fresh.length > 1;
  const done = useRef(onPrinted);
  useEffect(() => {
    done.current = onPrinted;
  });
  const id = now?.id;
  const fine = now?.status === "filed" || (now?.back !== undefined && !now.back.asksWhich);
  /** What's printed large: the total, or for a return the day that matters. */
  const [label, figure] = now?.back ? (now.back.droppedOn ? ["Dropped off", formatDate(now.back.droppedOn, "day")] : ["Send back by", now.back.sendBy ? formatDate(now.back.sendBy, "day") : "—"]) : ["Total", money(now?.totalCents)];
  useEffect(() => {
    if (!id) return;
    // Felt as the check mark lands, not before.
    const mark = setTimeout(() => buzz(fine ? "done" : "wrong"), OUT.duration * 1000 + 120);
    return () => clearTimeout(mark);
  }, [id, fine]);
  useEffect(() => {
    if (!id) return;
    const drop = setTimeout(() => done.current(id), more ? HURRY : STAY);
    return () => clearTimeout(drop);
  }, [id, more]);

  return (
    <AnimatePresence initial={false}>
      {(now || reading > 0) && (
        <m.div key="printer" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }} className="-mx-4 overflow-hidden px-4">
          <div className="relative mx-auto h-[10.25rem] w-60 max-w-full" aria-hidden>
            <div className="absolute inset-x-0 top-[3px] bottom-0 overflow-hidden px-3">
              <AnimatePresence mode="wait" initial={false}>
                {now ? (
                  <m.div key={now.id} initial={{ y: "-100%" }} animate={PUSHES} exit={{ y: 90, rotate: 3, scale: 0.94, opacity: 0, transition: { duration: 0.26, ease: [0.4, 0, 1, 1] } }} transition={OUT} className="receipt-shadow">
                    <div className="bg-surface px-4 pt-5 pb-6 text-center" style={{ clipPath: TORN }}>
                      <p className="truncate text-headline">{now.merchantName ?? "Receipt"}</p>
                      <div className="my-2.5 border-t border-dashed border-ink-3/50" />
                      <p className="flex items-baseline justify-between text-callout text-ink-2">
                        {label} <span className="tnum text-title text-ink">{figure}</span>
                      </p>
                      <p className={`mt-2 flex items-center justify-center gap-1.5 text-callout font-medium ${fine ? "text-good" : now.status === "failed" ? "text-bad" : "text-warn"}`}>
                        {fine ? (
                          <DrawnCheck className="size-5" after={640} />
                        ) : (
                          <TriangleAlert size={17} />
                        )}
                        {outcome(now)}
                      </p>
                    </div>
                  </m.div>
                ) : (
                  <m.div key="feeding" initial={{ y: "-60%" }} animate={{ y: 0 }} exit={{ y: "-100%", transition: { duration: 0.2 } }} transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }} className="receipt-shadow">
                    <div className="receipt-step overflow-hidden bg-surface px-4 pt-3 pb-6" style={{ clipPath: TORN }}>
                      <div className="h-24 overflow-hidden">
                        <div className="receipt-feed -mt-4 space-y-[5px]">
                          {[62, 44, 70, 52, 62, 44, 70, 52, 62, 44].map((w, i) => (
                            <span key={i} className="flex h-[3px] justify-between">
                              <span className="h-full rounded-full bg-ink-3/45" style={{ width: `${w}%` }} />
                              <span className="h-full w-[16%] rounded-full bg-accent/70" />
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </m.div>
                )}
              </AnimatePresence>
            </div>
            {/* The slot it comes out of. */}
            <div className={`absolute inset-x-0 top-0 h-1.5 rounded-full transition-colors duration-300 ${now && !fine ? "bg-warn" : "bg-accent"}`} />
          </div>
          <p className="pb-1 text-center text-callout text-ink-2" role="status">
            {now ? (
              <span className="sr-only">
                {now.merchantName ?? "Receipt"}, {now.back ? `${label} ${figure}` : figure}. {outcome(now)}
              </span>
            ) : (
              <>
                <span className="sr-only">Reading {plural(reading, "receipt")}. </span>No need to wait here.
              </>
            )}
            {/* Never empty, so nothing below moves. */}
            {now && <span aria-hidden>{fresh.length + reading > 1 ? `${fresh.length + reading - 1} to go` : "\u00a0"}</span>}
          </p>
        </m.div>
      )}
    </AnimatePresence>
  );
}
