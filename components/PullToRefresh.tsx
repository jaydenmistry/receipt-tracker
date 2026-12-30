"use client";

import { animate, m, type MotionValue, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { fetchCharges } from "@/app/(app)/bank/actions";
import { toast } from "@/components/Toaster";
import { isBusy } from "@/lib/client/busy";
import { releaseVelocity, type Sample } from "@/lib/client/gesture";
import { buzz } from "@/lib/client/haptics";
import { moveTo, newerVersion } from "@/lib/client/version";
import { ARMED, canRefresh, pulled, RESTING } from "@/lib/pull-refresh";

type Phase = "idle" | "pulling" | "armed" | "printing" | "done";
/** Long enough to see it print, however fast the answer comes. */
const AT_LEAST = 900;
const AT_MOST = 12_000;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * Pull a page down from its top to fetch it afresh. A little receipt prints
 * out as it comes down, tears loose once it's far enough, keeps printing while
 * the page loads, and gets a check mark. The page follows the finger 1:1 at
 * first and can be pushed back up at any moment; letting go hands its speed on.
 */
export function PullToRefresh({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const reduce = useReducedMotion() ?? false;
  const pull = useMotionValue(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [said, setSaid] = useState("");
  const [loading, start] = useTransition();
  const loaded = useRef<(() => void) | null>(null);
  const live = canRefresh(path);

  useEffect(() => {
    if (loading) return;
    loaded.current?.();
    loaded.current = null;
  }, [loading]);

  const latest = useRef({ phase, refresh: async () => {} });
  useEffect(() => {
    latest.current = {
      phase,
      refresh: async () => {
        if (!navigator.onLine) {
          setPhase("idle");
          animate(pull, 0, { type: "spring", bounce: 0, duration: 0.35 });
          return void toast({ message: "No connection. Try again when you’re online.", tone: "error" });
        }
        setPhase("printing");
        setSaid("Refreshing");
        animate(pull, RESTING, { type: "spring", bounce: 0, duration: 0.3 });
        const work = async () => {
          // An update came out: the whole page comes back, fresh as well.
          const version = await newerVersion();
          if (version && !isBusy() && moveTo(version)) return wait(AT_MOST);
          if (path === "/bank") await fetchCharges().catch(() => {});
          const done = new Promise<void>((resolve) => (loaded.current = resolve));
          start(() => router.refresh());
          await done;
        };
        await Promise.race([Promise.all([work(), wait(AT_LEAST)]), wait(AT_MOST)]);
        setPhase("done");
        setSaid("Up to date");
        buzz("done");
        await wait(520);
        // Gone on to another page meanwhile, or pulled again: leave that alone.
        setPhase((p) => (p === "done" ? "idle" : p));
        animate(pull, 0, { type: "spring", bounce: 0, duration: 0.4 });
      },
    };
  });

  useEffect(() => {
    if (!live) return;
    let from: { x: number; y: number } | null = null;
    let samples: Sample[] = [];
    let pulling = false;
    let armed = false;

    const letGo = (velocity: number) => {
      from = null;
      if (!pulling) return;
      pulling = false;
      if (armed) return void latest.current.refresh();
      setPhase("idle");
      animate(pull, 0, { type: "spring", bounce: 0, duration: 0.35, velocity });
    };
    const onStart = (e: TouchEvent) => {
      if (pulling || e.touches.length !== 1) return letGo(0);
      from = null;
      if (latest.current.phase !== "idle" || scrollY > 0 || isBusy()) return;
      for (let el = e.target as Element | null; el && el !== document.body; el = el.parentElement) {
        // A list of its own that isn't at its top.
        if (el.scrollTop > 0) return;
      }
      const t = e.touches[0]!;
      pull.stop();
      from = { x: t.clientX, y: t.clientY };
      armed = false;
    };
    const onMove = (e: TouchEvent) => {
      if (!from) return;
      const t = e.touches[0]!;
      const dx = t.clientX - from.x;
      const dy = t.clientY - from.y;
      if (!pulling) {
        // Decided within the first few pixels: after that the browser has taken the gesture for scrolling.
        if (Math.abs(dx) > Math.abs(dy) || dy < 0 || scrollY > 0) {
          if (Math.hypot(dx, dy) > 3) from = null;
          return;
        }
        if (dy < 3) return;
        if (!e.cancelable) return void (from = null);
        pulling = true;
        from = { x: t.clientX, y: t.clientY };
        samples = [];
        setPhase("pulling");
      }
      if (e.cancelable) e.preventDefault();
      const y = pulled(t.clientY - from.y);
      pull.set(y);
      samples.push({ t: e.timeStamp, v: y });
      if (samples.length > 6) samples.shift();
      if (armed !== y >= ARMED) {
        armed = y >= ARMED;
        setPhase(armed ? "armed" : "pulling");
        buzz("tick");
      }
    };
    const onEnd = (e: TouchEvent) => letGo(releaseVelocity(samples, e.timeStamp));
    const onCancel = () => {
      armed = false;
      letGo(0);
    };

    addEventListener("touchstart", onStart, { passive: true });
    // Not passive: once the page is being pulled, it isn't scrolled as well.
    addEventListener("touchmove", onMove, { passive: false });
    addEventListener("touchend", onEnd);
    addEventListener("touchcancel", onCancel);
    return () => {
      removeEventListener("touchstart", onStart);
      removeEventListener("touchmove", onMove);
      removeEventListener("touchend", onEnd);
      removeEventListener("touchcancel", onCancel);
      if (pulling) onCancel();
    };
  }, [live, pull]);

  return (
    <div className="relative">
      <Printer pull={pull} phase={phase} still={reduce} />
      <m.div style={{ y: pull }}>{children}</m.div>
      <p role="status" className="sr-only">
        {said}
      </p>
    </div>
  );
}

/** The receipt, all of it: how much is out depends on the pull. */
const W = 60;
const H = 200;
/** Torn off the roll: a zigzag along the lower edge. */
const PAPER = `M0 0H${W}V${H - 4}${Array.from({ length: 12 }, (_, i) => `L${W - (i + 1) * 5} ${i % 2 ? H - 4 : H}`).join("")}Z`;
/** An item and its price on every line, in a pattern that repeats every second one, so it can print on forever. */
const LINES = Array.from({ length: 23 }, (_, i) => ({ y: -10 + i * 8, item: i % 2 ? 17 : 25, price: i % 2 ? 9 : 6 }));
/** Paper is white and ink is dark whatever the theme, like the real thing. */
const INK = { paper: "#fffefb", edge: "#d9dbdf", item: "#a3a9b3", price: "#5b86e5", bars: "#3a414c", good: "#15803d" };
const BARS = [1.6, 0.8, 0.8, 2.2, 0.8, 1.4, 0.8, 0.8, 2.2, 1.4, 0.8, 1.8, 0.8, 0.8, 1.6].reduce<{ x: number; w: number }[]>((l, w) => [...l, { x: l.length ? l.at(-1)!.x + l.at(-1)!.w + 1.3 : 9.6, w }], []);

function Printer({ pull, phase, still }: { pull: MotionValue<number>; phase: Phase; still: boolean }) {
  // Always a little less than the room the page has made: the further it's pulled, the longer the receipt.
  const y = useTransform(pull, [0, 10, 10 + H], [-H, -H, 0]);
  const slot = useTransform(pull, [0, 12], [0, 1]);
  const width = useTransform(pull, [0, 34], [0.35, 1]);
  const lit = phase === "armed" || phase === "printing";
  return (
    // In front of the page, which isn't see-through and would cut off its shadow.
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center pt-[calc(env(safe-area-inset-top)+0.375rem)]">
      <m.div style={{ opacity: slot }} className="relative w-24">
        <div className="absolute inset-x-0 top-[3px] h-[13.5rem] overflow-hidden">
          <m.div style={still ? { opacity: slot, y } : { y }} className="mx-auto w-[60px]">
            <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className={`block origin-[50%_60%] overflow-visible ${phase === "armed" ? "receipt-torn" : phase === "printing" ? "receipt-step" : ""}`}>
              <path d={PAPER} fill={INK.paper} stroke={INK.edge} className="[filter:drop-shadow(0_3px_7px_rgb(0_0_0/0.18))]" strokeWidth={0.75} strokeLinejoin="round" />
              <clipPath id="receipt-print">
                <path d={`M6 0H${W - 6}V${H - 27}H6Z`} />
              </clipPath>
              <g clipPath="url(#receipt-print)" className={`transition-opacity duration-200 ${phase === "done" ? "opacity-15" : ""}`}>
                <g className={phase === "printing" ? "receipt-feed" : ""} strokeWidth={2.6} strokeLinecap="round">
                  {LINES.map((l) => (
                    <g key={l.y}>
                      <path d={`M10 ${l.y}h${l.item}`} stroke={INK.item} />
                      <path d={`M${W - 10 - l.price} ${l.y}h${l.price}`} stroke={INK.price} />
                    </g>
                  ))}
                </g>
              </g>
              <g fill={INK.bars}>
                {BARS.map((b) => (
                  <rect key={b.x} x={b.x} y={H - 21} width={b.w} height={11} />
                ))}
              </g>
              <g className={`origin-[50%_71%] transition-[opacity,scale] duration-300 ease-(--ease-out-quick) ${phase === "done" ? "scale-100 opacity-100" : "scale-50 opacity-0"}`}>
                <circle cx={W / 2} cy={H - 49} r={14} fill={INK.good} />
                <path d={`M${W / 2 - 6} ${H - 48.5}l4.2 4.4 8-9`} pathLength={1} fill="none" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={1} strokeDashoffset={phase === "done" ? 0 : 1} stroke={INK.paper} className={phase === "done" ? "transition-[stroke-dashoffset] delay-100 duration-250 ease-out" : ""} />
              </g>
            </svg>
          </m.div>
        </div>
        {/* The slot it comes out of. */}
        <m.div style={{ scaleX: width }} className={`absolute inset-x-2 top-0 h-[6px] rounded-full transition-colors duration-200 ${lit ? "bg-accent" : phase === "done" ? "bg-good" : "bg-ink-3"}`} />
      </m.div>
    </div>
  );
}
