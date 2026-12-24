"use client";

import { ChevronLeft, ChevronRight, Download, X, ZoomIn, ZoomOut } from "lucide-react";
import { animate, m, useMotionValue, useReducedMotion, type MotionValue } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { project, releaseVelocity, rubberband as rubber } from "@/lib/client/gesture";
import { useOwnTouches } from "@/lib/client/own-touches";

export interface ViewerPage {
  id: string;
  pageNo: number;
  width: number | null;
  height: number | null;
  /** What it's of, when photos of different receipts are looked through together. */
  label?: string;
}

const MAX = 5;
const DOUBLE_TAP_ZOOM = 2.5;
/** Smaller than the shared slop: a zoomed photo should start panning sooner. */
const SLOP = 8;
const spring = (velocity = 0, duration = 0.4) => ({ type: "spring" as const, bounce: 0, duration, velocity });
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Full-screen receipt photo. Opens out of the image on the page and shrinks
 * back into it. Touch: pinch to zoom, double-tap to zoom in at that spot,
 * drag to pan when zoomed, swipe down to close, swipe sideways for the next
 * page, tap to hide the controls. Mouse and keyboard: wheel or +/− to zoom,
 * drag to pan, arrows for pages, Esc to close.
 */
export function PhotoViewer({
  pages,
  index,
  onIndex,
  open,
  onClose,
  source,
  focus,
  downloadHref,
}: {
  pages: ViewerPage[];
  index: number;
  onIndex: (i: number) => void;
  open: boolean;
  onClose: () => void;
  /** The on-page image this grows out of and returns to. */
  source: () => HTMLElement | null;
  /** Opens zoomed in on this: a point on the photo, and how much of its width goes across the screen (all as shares). */
  focus?: { x: number; y: number; w: number } | null;
  downloadHref: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion() ?? false;
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const s = useMotionValue(1);
  const bg = useMotionValue(0);
  const [chrome, setChrome] = useState(true);
  const [view, setView] = useState({ w: 390, h: 844 });
  const [natural, setNatural] = useState<Record<string, { w: number; h: number }>>({});
  const page = pages[index]!;

  const latest = useRef({ onClose, onIndex, index, pages, open });
  useEffect(() => {
    latest.current = { onClose, onIndex, index, pages, open };
  });

  // The photo's size at scale 1: as large as fits the screen.
  const nat = natural[page.id] ?? (page.width && page.height ? { w: page.width, h: page.height } : { w: 3, h: 4 });
  const fitIn = (v: { w: number; h: number }) => {
    const ratio = nat.w / nat.h;
    return v.w / v.h > ratio ? { w: v.h * ratio, h: v.h } : { w: v.w, h: v.w / ratio };
  };
  const fit = fitIn(view);
  const bounds = (scale: number) => ({ x: Math.max(0, (fit.w * scale - view.w) / 2), y: Math.max(0, (fit.h * scale - view.h) / 2) });

  // Where the page image sits, as a transform of the full-screen one.
  const sourceTransform = (v: { w: number; h: number }) => {
    const el = source();
    if (!el || reduce) return null;
    const r = el.getBoundingClientRect();
    if (!r.width) return null;
    return { x: r.left + r.width / 2 - v.w / 2, y: r.top + r.height / 2 - v.h / 2, s: r.width / fitIn(v).w, el };
  };
  /** Where `focus` ends up, kept within the photo's edges. */
  const zoomedIn = (v: { w: number; h: number }) => {
    if (!focus) return { x: 0, y: 0, s: 1 };
    const f = fitIn(v);
    const k = clamp(v.w / (focus.w * f.w), 1, MAX);
    const [bx, by] = [Math.max(0, (f.w * k - v.w) / 2), Math.max(0, (f.h * k - v.h) / 2)];
    return { x: clamp((0.5 - focus.x) * f.w * k, -bx, bx), y: clamp((0.5 - focus.y) * f.h * k, -by, by), s: k };
  };
  const fade = useMotionValue(1);
  const hidden = useRef<HTMLElement | null>(null);
  const exitVelocity = useRef({ x: 0, y: 0 });

  useLayoutEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open) {
      if (d.open) return;
      d.showModal();
      const st = stage.current!;
      const v = { w: st.clientWidth, h: st.clientHeight };
      setView(v);
      setChrome(true);
      const from = sourceTransform(v);
      const to = zoomedIn(v);
      if (from) {
        x.set(from.x);
        y.set(from.y);
        s.set(from.s);
        from.el.style.visibility = "hidden";
        hidden.current = from.el;
        animate(x, to.x, spring());
        animate(y, to.y, spring());
        animate(s, to.s, spring());
      } else {
        x.set(to.x);
        y.set(to.y);
        s.set(to.s);
        fade.set(0);
        animate(fade, 1, { duration: 0.2 });
      }
      animate(bg, 1, { duration: 0.25 });
      return;
    }
    if (!d.open) return;
    const to = s.get() > 1.01 ? null : sourceTransform(view);
    const done = () => {
      if (hidden.current) hidden.current.style.visibility = "";
      hidden.current = null;
      d.close();
      bg.set(0);
      fade.set(1);
    };
    const v = exitVelocity.current;
    exitVelocity.current = { x: 0, y: 0 };
    animate(bg, 0, { duration: 0.22 });
    if (to) {
      animate(x, to.x, spring(v.x, 0.35));
      animate(s, to.s, spring(0, 0.35));
      animate(y, to.y, spring(v.y, 0.35)).then(done);
    } else animate(fade, 0, { duration: 0.18 }).then(done);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on open/close only
  }, [open]);

  useEffect(
    () => () => {
      if (hidden.current) hidden.current.style.visibility = "";
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    const onResize = () => stage.current && setView({ w: stage.current.clientWidth, h: stage.current.clientHeight });
    addEventListener("resize", onResize);
    return () => removeEventListener("resize", onResize);
  }, [open]);

  const close = (vx = 0, vy = 0) => {
    exitVelocity.current = { x: vx, y: vy };
    latest.current.onClose();
  };

  /** Zoom to `scale`, keeping the screen point (px, py) still. */
  const zoomTo = (scale: number, px = view.w / 2, py = view.h / 2, animated = true) => {
    const k = clamp(scale, 1, MAX);
    const cx = view.w / 2;
    const cy = view.h / 2;
    const lx = (px - cx - x.get()) / s.get();
    const ly = (py - cy - y.get()) / s.get();
    const b = bounds(k);
    const tx = clamp(px - cx - lx * k, -b.x, b.x);
    const ty = clamp(py - cy - ly * k, -b.y, b.y);
    if (!animated || reduce) {
      s.set(k);
      x.set(tx);
      y.set(ty);
      return;
    }
    animate(s, k, spring(0, 0.35));
    animate(x, tx, spring(0, 0.35));
    animate(y, ty, spring(0, 0.35));
  };

  const goTo = (next: number, dir: 1 | -1, velocity = 0) => {
    const { pages: ps, onIndex: set } = latest.current;
    if (next < 0 || next >= ps.length) return void animate(x, 0, spring(velocity, 0.35));
    s.set(1);
    y.set(0);
    if (reduce) {
      x.set(0);
      return set(next);
    }
    animate(x, -dir * view.w, spring(velocity, 0.3)).then(() => {
      if (!latest.current.open) return; // closed in the middle of the swipe
      set(next);
      x.set(dir * view.w);
      animate(x, 0, spring(0, 0.35));
    });
  };

  // --- Gestures -------------------------------------------------------------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const g = useRef<{
    mode: "pending" | "pan" | "dismiss" | "page" | "pinch";
    sx: number;
    sy: number;
    tx: number;
    ty: number;
    scale: number;
    t: number;
    dist: number;
    samples: { t: number; x: number; y: number }[];
    moved: boolean;
  } | null>(null);
  useOwnTouches(stage, () => pointers.current.size > 0);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const begin = (now: number) => {
    const ps = [...pointers.current.values()];
    x.stop();
    y.stop();
    s.stop();
    if (ps.length >= 2) {
      const [a, b] = ps as [{ x: number; y: number }, { x: number; y: number }];
      g.current = {
        mode: "pinch",
        sx: (a.x + b.x) / 2,
        sy: (a.y + b.y) / 2,
        tx: x.get(),
        ty: y.get(),
        scale: s.get(),
        t: now,
        dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        samples: [],
        moved: true,
      };
    } else if (ps[0]) {
      g.current = { mode: s.get() > 1.01 ? "pan" : "pending", sx: ps[0].x, sy: ps[0].y, tx: x.get(), ty: y.get(), scale: s.get(), t: now, dist: 0, samples: [{ t: now, x: ps[0].x, y: ps[0].y }], moved: false };
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as Element).closest("button, a")) return;
    stage.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    begin(e.timeStamp);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    const st = g.current;
    if (!p || !st) return;
    p.x = e.clientX;
    p.y = e.clientY;
    const cx = view.w / 2;
    const cy = view.h / 2;
    if (st.mode === "pinch") {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      if (!b) return;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      let k = st.scale * (Math.hypot(a.x - b.x, a.y - b.y) / st.dist);
      if (k < 1) k = 1 - rubber(1 - k, 1) * 0.5;
      if (k > MAX) k = MAX + rubber(k - MAX, MAX) * 0.5;
      const lx = (st.sx - cx - st.tx) / st.scale;
      const ly = (st.sy - cy - st.ty) / st.scale;
      s.set(k);
      x.set(mx - cx - lx * k);
      y.set(my - cy - ly * k);
      return;
    }
    const dx = e.clientX - st.sx;
    const dy = e.clientY - st.sy;
    st.samples.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    if (st.samples.length > 6) st.samples.shift();
    if (st.mode === "pending") {
      if (Math.hypot(dx, dy) < SLOP) return;
      st.moved = true;
      st.mode = Math.abs(dy) > Math.abs(dx) || pages.length < 2 ? "dismiss" : "page";
    }
    st.moved = true;
    if (st.mode === "pan") {
      const b = bounds(s.get());
      const nx = st.tx + dx;
      const ny = st.ty + dy;
      x.set(Math.abs(nx) > b.x ? Math.sign(nx) * (b.x + rubber(Math.abs(nx) - b.x, view.w)) : nx);
      y.set(Math.abs(ny) > b.y ? Math.sign(ny) * (b.y + rubber(Math.abs(ny) - b.y, view.h)) : ny);
    } else if (st.mode === "dismiss") {
      x.set(dx * 0.8);
      y.set(dy);
      const k = Math.min(1, Math.abs(dy) / (view.h * 0.6));
      s.set(1 - k * 0.3);
      bg.set(1 - k);
    } else if (st.mode === "page") {
      const atEdge = (dx > 0 && index === 0) || (dx < 0 && index === pages.length - 1);
      x.set(atEdge ? rubber(dx, view.w) : dx);
    }
  };

  const velocity = (st: NonNullable<typeof g.current>, now: number) => {
    const along = (k: "x" | "y") => releaseVelocity(st.samples.map((p) => ({ t: p.t, v: p[k] })), now);
    return { x: along("x"), y: along("y") };
  };

  const onPointerEnd = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId)) return;
    const st = g.current;
    if (!st) return;
    if (st.mode === "pinch") {
      if (pointers.current.size > 0) return begin(e.timeStamp); // one finger left: carry on panning
      g.current = null;
      const k = s.get();
      if (k < 1.01) return zoomTo(1);
      if (k > MAX) return zoomTo(MAX, e.clientX, e.clientY);
      const b = bounds(k);
      animate(x, clamp(x.get(), -b.x, b.x), spring(0, 0.35));
      animate(y, clamp(y.get(), -b.y, b.y), spring(0, 0.35));
      return;
    }
    if (pointers.current.size > 0) return;
    g.current = null;
    const v = e.type === "pointerup" ? velocity(st, e.timeStamp) : { x: 0, y: 0 };

    if (!st.moved && e.type === "pointerup") return tap(e.clientX, e.clientY, e.timeStamp);
    if (st.mode === "pan") {
      const b = bounds(s.get());
      animate(x, clamp(x.get() + project(v.x), -b.x, b.x), spring(v.x, 0.5));
      animate(y, clamp(y.get() + project(v.y), -b.y, b.y), spring(v.y, 0.5));
    } else if (st.mode === "dismiss") {
      if (Math.abs(y.get() + project(v.y)) > view.h * 0.22) return close(v.x, v.y);
      animate(x, 0, spring(v.x, 0.35));
      animate(y, 0, spring(v.y, 0.35));
      animate(s, 1, spring(0, 0.35));
      animate(bg, 1, { duration: 0.2 });
    } else if (st.mode === "page") {
      const projected = x.get() + project(v.x);
      if (projected < -view.w * 0.3) goTo(index + 1, 1, v.x);
      else if (projected > view.w * 0.3) goTo(index - 1, -1, v.x);
      else animate(x, 0, spring(v.x, 0.35));
    }
  };

  // One tap shows or hides the controls; two zoom in or out. Waiting out a
  // possible second tap is the price of double-tap, paid only here.
  const tap = (px: number, py: number, t: number) => {
    const prev = lastTap.current;
    if (prev && t - prev.t < 300 && Math.hypot(px - prev.x, py - prev.y) < 40) {
      lastTap.current = null;
      if (tapTimer.current) clearTimeout(tapTimer.current);
      return s.get() > 1.01 ? zoomTo(1) : zoomTo(DOUBLE_TAP_ZOOM, px, py);
    }
    lastTap.current = { t, x: px, y: py };
    if (tapTimer.current) clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => setChrome((c) => !c), 300);
  };
  useEffect(
    () => () => {
      if (tapTimer.current) clearTimeout(tapTimer.current);
    },
    [],
  );

  const onWheel = (e: React.WheelEvent) => {
    const k = s.get() * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002));
    zoomTo(k, e.clientX, e.clientY, false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") goTo(index + 1, 1);
    else if (e.key === "ArrowLeft") goTo(index - 1, -1);
    else if (e.key === "+" || e.key === "=") zoomTo(s.get() * 1.6);
    else if (e.key === "-") zoomTo(s.get() / 1.6);
    else if (e.key === "0") zoomTo(1);
    else return;
    e.preventDefault();
  };

  // Escape: close through the parent so the exit animates.
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    const cancel = (e: Event) => {
      // A file picker inside that was dismissed fires a bubbling "cancel" too: not ours.
      if (e.target !== d) return;
      e.preventDefault();
      close();
    };
    d.addEventListener("cancel", cancel);
    return () => d.removeEventListener("cancel", cancel);
  }, []);

  const button = "pressable flex size-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md";

  return (
    <dialog
      ref={dialog}
      aria-label={`Receipt photo${page.label ? `, ${page.label}` : ""}${pages.length > 1 ? `, ${page.label ? "" : "page "}${index + 1} of ${pages.length}` : ""}`}
      onKeyDown={onKeyDown}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 backdrop:bg-transparent"
    >
      <Backdrop opacity={bg} />
      <m.div style={{ opacity: fade }} className="absolute inset-0">
        <div
          ref={stage}
          className="absolute inset-0 touch-none select-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onWheel={onWheel}
        >
          <m.img
            key={page.id}
            src={`/api/files/${page.id}/display`}
            alt={`Receipt page ${page.pageNo}`}
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth) setNatural((n) => ({ ...n, [page.id]: { w: img.naturalWidth, h: img.naturalHeight } }));
            }}
            style={{ x, y, scale: s, width: fit.w, height: fit.h, left: (view.w - fit.w) / 2, top: (view.h - fit.h) / 2 }}
            className="absolute max-w-none origin-center cursor-grab active:cursor-grabbing"
          />
        </div>
      </m.div>

      <m.div
        inert={!chrome}
        style={{ opacity: bg }}
        className={`pointer-events-none absolute inset-x-0 top-0 transition-opacity duration-200 ${chrome ? "" : "!opacity-0"}`}
      >
        <div className="flex items-center justify-between bg-linear-to-b from-black/50 to-transparent px-3 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-6 text-white">
          <OverButton onPress={() => close()} aria-label="Close" className={`pointer-events-auto ${button}`}>
            <X size={22} aria-hidden />
          </OverButton>
          {pages.length > 1 && (
            <p className="tnum min-w-0 px-2 text-center text-callout font-medium" aria-hidden>
              {page.label && <span className="block">{page.label}</span>}
              <span className={page.label ? "block text-footnote opacity-80" : ""}>
                {index + 1} of {pages.length}
              </span>
            </p>
          )}
          <a href={downloadHref} aria-label="Download original" className={`pointer-events-auto ${button}`}>
            <Download size={20} aria-hidden />
          </a>
        </div>
      </m.div>

      <m.div
        inert={!chrome}
        style={{ opacity: bg }}
        className={`pointer-events-none absolute inset-x-0 bottom-0 flex justify-center gap-3 pb-[calc(env(safe-area-inset-bottom)+1rem)] transition-opacity duration-200 ${chrome ? "" : "!opacity-0"}`}
      >
        {pages.length > 1 && (
          <OverButton onPress={() => goTo(index - 1, -1)} disabled={index === 0} aria-label={page.label ? "Previous photo" : "Previous page"} className={`pointer-events-auto disabled:opacity-40 ${button}`}>
            <ChevronLeft size={22} aria-hidden />
          </OverButton>
        )}
        <span className="hidden gap-3 pointer-fine:flex">
          <button type="button" onClick={() => zoomTo(s.get() / 1.6)} aria-label="Zoom out" className={`pointer-events-auto ${button}`}>
            <ZoomOut size={20} aria-hidden />
          </button>
          <button type="button" onClick={() => zoomTo(s.get() * 1.6)} aria-label="Zoom in" className={`pointer-events-auto ${button}`}>
            <ZoomIn size={20} aria-hidden />
          </button>
        </span>
        {pages.length > 1 && (
          <OverButton onPress={() => goTo(index + 1, 1)} disabled={index === pages.length - 1} aria-label={page.label ? "Next photo" : "Next page"} className={`pointer-events-auto disabled:opacity-40 ${button}`}>
            <ChevronRight size={22} aria-hidden />
          </OverButton>
        )}
      </m.div>
    </dialog>
  );
}

/**
 * A button over the photo. On touch it acts as the finger lifts, because
 * Chrome drops the click of a tap that comes right after a swipe.
 */
function OverButton({ onPress, ...rest }: { onPress: () => void } & Omit<React.ComponentProps<"button">, "onClick" | "onPointerUp" | "type">) {
  const lifted = useRef(-Infinity);
  return (
    <button
      type="button"
      {...rest}
      onPointerUp={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        // Slid off the button before letting go: changed their mind.
        if (e.pointerType === "mouse" || rest.disabled || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
        lifted.current = e.timeStamp;
        onPress();
      }}
      // A mouse, a keyboard, or the click that follows a touch that was already dealt with.
      onClick={(e) => e.timeStamp - lifted.current > 700 && onPress()}
    />
  );
}

function Backdrop({ opacity }: { opacity: MotionValue<number> }) {
  return <m.div aria-hidden style={{ opacity }} className="absolute inset-0 bg-black" />;
}
