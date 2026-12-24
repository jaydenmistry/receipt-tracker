"use client";

import { Camera, Loader2, Plus, RefreshCw, RotateCcw, Trash2, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { useCapture } from "@/components/capture/Capture";
import { sendPhoto, useCamera } from "@/components/RetakeButton";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";
import { useBusy } from "@/lib/client/busy";
import { buzz } from "@/lib/client/haptics";
import { useOwnTouches } from "@/lib/client/own-touches";
import { plural } from "@/lib/format";
import { cut, cutSize, isUsable, MAX_RECEIPTS, NARROW, type Outline, type Point, type Quad, turn } from "@/lib/photo/quad";
import { discardPhoto, findAgain, saveSplitPhoto } from "../actions";

interface Photo {
  url: string;
  width: number;
  height: number;
  /** Of the photo as it was sent, which is what gets cut up. */
  longSide: number | null;
}
interface Item extends Outline {
  key: number;
}

const PROBLEM: Record<string, string> = {
  off: "We can’t find them for you right now, so outline each receipt yourself.",
  limit: "We can’t look at more photos for now. Outline each receipt yourself, or come back later and try again.",
  login: "We couldn’t look at this photo because of a problem on the server. Outline each receipt yourself, or try again once an admin has fixed it.",
  failed: "We couldn’t look at this photo. Try again, or outline each receipt yourself.",
};
/** What may stop one being read: a word for its picture, and what to do about it. */
const HINT = {
  blurry: ["Blurry", "This one looks blurry."],
  cut_off: ["Cut off", "Part of this one is outside the photo."],
  covered: ["Covered", "Something covers part of this one."],
  small: ["Small", "This one is small in the photo, so its print may be hard to read."],
} as const;
function hintFor(x: Outline, photo: Photo): keyof typeof HINT | null {
  if (x.retake) return null;
  if (x.problem) return x.problem;
  const k = photo.longSide ? photo.longSide / Math.max(photo.width, photo.height) : null;
  return k && cutSize(x.q, photo.width * k, photo.height * k, Infinity).width < NARROW ? "small" : null;
}
const CORNERS = ["Top left", "Top right", "Bottom right", "Bottom left"];
const START: Quad = [
  [0.3, 0.3],
  [0.7, 0.3],
  [0.7, 0.7],
  [0.3, 0.7],
];
const points = (q: Quad) => q.map((p) => p.join(",")).join(" ");
const middle = (q: Quad): Point => [q.reduce((s, p) => s + p[0], 0) / 4, q.reduce((s, p) => s + p[1], 0) / 4];
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The photo someone is watching Claude look through, so the answer can be felt when it comes. */
let watching: string | null = null;
export function Waiting({ id }: { id: string }) {
  useEffect(() => {
    watching = id;
  }, [id]);
  return null;
}

/**
 * The outlines Claude drew, over the photo, and what each one cuts out. The
 * cut-outs are made with the code the server files them with, so what's shown
 * is what gets saved. Tapping one zooms in to move its corners, or to take a
 * photo of just that one while the paper is still at hand.
 */
export function SplitEditor({ id, photo, outlines, problem }: { id: string; photo: Photo; outlines: Outline[]; problem: string | null }) {
  const router = useRouter();
  const { follow } = useCapture();
  useBusy(true); // moved corners are only here until they're saved
  const [items, setItems] = useState<Item[]>(() => outlines.map((x, key) => ({ ...x, key })));
  const nextKey = useRef(outlines.length);
  const pixels = usePixels(photo.url);
  // The sheet keeps what it was showing while it slides away.
  const [fixing, setFixing] = useState<{ key: number; from: Quad; isNew: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [sending, setSending] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const current = items.findIndex((i) => i.key === fixing?.key);
  const shown = items[current];
  const hint = shown ? hintFor(shown, photo) : null;
  const doubtful = items.filter((i) => hintFor(i, photo)).length;
  const tilt = photo.width / photo.height;

  useEffect(() => {
    if (watching !== id) return;
    watching = null;
    if (problem !== "skipped") buzz(problem || outlines.length === 0 ? "wrong" : "done");
  }, [id, problem, outlines.length]);

  const plain = (list: Item[]): Outline[] => list.map(({ q, problem: p, retake }) => ({ q, problem: p, retake }));
  const camera = useCamera(async (file) => {
    if (!shown) return;
    setSending(true);
    setSheetError(null);
    const r = await sendPhoto<{ retake: string }>(`/api/splits/${id}`, file, { outlines: JSON.stringify(plain(items)), at: String(current) });
    setSending(false);
    if (!r.ok) {
      buzz("wrong");
      return setSheetError(r.error);
    }
    buzz("done");
    setItems((l) => l.map((i) => (i.key === shown.key ? { ...i, retake: r.body.retake } : i)));
  });

  function fix(item: Item, isNew = false) {
    setFixing({ key: item.key, from: item.q, isNew });
    setSheetError(null);
    setOpen(true);
  }
  function add() {
    const item: Item = { key: nextKey.current++, q: START, problem: null, retake: null };
    setItems([...items, item]);
    fix(item, true);
  }
  function remove(at: number) {
    const gone = items[at]!;
    setOpen(false);
    setItems(items.filter((_, i) => i !== at));
    toast({ message: "Outline removed", action: { label: "Undo", run: () => setItems((l) => l.toSpliced(at, 0, gone)) } });
  }
  function again() {
    setError(null);
    start(async () => {
      const r = await findAgain(id).catch(() => ({ ok: false as const, error: "No connection. Your photo is still here, so try again." }));
      if (!r.ok) setError(r.error);
    });
  }
  function save() {
    setError(null);
    start(async () => {
      const r = await saveSplitPhoto(id, plain(items)).catch(() => ({ ok: false as const, error: "No connection. Your photo is still here, so try again." }));
      if (!r.ok) return setError(r.error);
      toast(r.failed ? { message: `Saved ${plural(r.ids.length, "receipt")}. ${r.failed} couldn’t be cut out.`, tone: "error" } : { message: `Saved ${plural(r.ids.length, "receipt")}` });
      follow(r.ids);
      router.replace("/scan");
    });
  }

  const takePhoto = (
    <button type="button" className="btn-secondary h-auto min-h-12 w-full py-2" disabled={sending} onClick={camera.open}>
      {sending ? <Loader2 size={17} className="animate-spin" aria-hidden /> : <Camera size={17} aria-hidden />} {sending ? "Sending the photo…" : shown?.retake ? "Take it again" : "Take a photo of just this one"}
    </button>
  );

  return (
    <div className="mx-auto max-w-xl space-y-4">
      {(problem && PROBLEM[problem]) || (items.length === 0 && !problem) ? (
        <p className="flex gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-callout text-warn">
          <TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden />
          {problem ? PROBLEM[problem] : "No receipts were found in this photo. You can outline them yourself."}
        </p>
      ) : null}
      {problem && problem !== "off" && PROBLEM[problem] && items.length === 0 && (
        <button type="button" className="btn-secondary h-auto min-h-12 w-full py-2" disabled={pending} onClick={again}>
          <RefreshCw size={17} aria-hidden /> Try again
        </button>
      )}

      <div className="relative mx-auto overflow-hidden rounded-2xl bg-surface-2" style={{ aspectRatio: tilt, width: `min(100%, ${52 * tilt}dvh)` }}>
        <img src={photo.url} alt="Your photo" className="size-full" />
        {/* The cut-outs below do the same with a keyboard. */}
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
          {items.map((i) => (
            <polygon key={i.key} points={points(i.q)} className={`cursor-pointer ${i.retake ? "fill-black/45 stroke-white/70" : hintFor(i, photo) ? "fill-warn/15 stroke-warn" : "fill-accent/15 stroke-accent"}`} strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" onClick={() => !pending && fix(i)} />
          ))}
        </svg>
        {items.map((i, n) => {
          const [x, y] = middle(i.q);
          return (
            <span key={i.key} aria-hidden className={`tnum pointer-events-none absolute flex size-7 -translate-1/2 items-center justify-center rounded-full text-footnote font-semibold ${hintFor(i, photo) ? "bg-warn text-surface" : "bg-accent text-accent-ink"}`} style={{ left: `${x * 100}%`, top: `${y * 100}%` }}>
              {n + 1}
            </span>
          );
        })}
      </div>

      <div>
        <h2 className="px-1 text-headline">{plural(items.length, "receipt")}</h2>
        {items.length > 0 && (
          <p className={`px-1 text-footnote ${doubtful ? "text-warn" : "text-ink-2"}`}>
            {doubtful ? `${doubtful === items.length ? (doubtful === 1 ? "It" : "They") : doubtful} may be hard to read. Tap ${doubtful === 1 ? "it" : "one"} to take a new photo of just that receipt.` : "Tap one to move its corners, turn it, take a better photo of it or remove it."}
          </p>
        )}
        <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {items.map((i, n) => {
            const h = hintFor(i, photo);
            return (
              <li key={i.key}>
                <button type="button" disabled={pending} onClick={() => fix(i)} aria-label={`Fix receipt ${n + 1}${h ? `, ${HINT[h][0].toLowerCase()}` : i.retake ? ", new photo" : ""}`} className={`pressable relative flex h-36 w-full items-center justify-center overflow-hidden rounded-xl bg-surface-2 p-2 ${h ? "ring-2 ring-warn" : ""}`}>
                  {i.retake ? <img src={`${photo.url}?retake=${i.retake}`} alt="" className="max-h-full max-w-full rounded object-contain" /> : <CutOut pixels={pixels} q={i.q} />}
                  <span aria-hidden className="tnum absolute bottom-1.5 left-1.5 rounded-md bg-black/60 px-1.5 text-footnote font-medium text-white">
                    {n + 1}
                  </span>
                  {(h || i.retake) && (
                    <span aria-hidden className={`absolute top-1.5 right-1.5 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-footnote font-medium ${h ? "bg-warn-soft text-warn" : "bg-black/60 text-white"}`}>
                      {h ? HINT[h][0] : <Camera size={14} />}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
          {items.length < MAX_RECEIPTS && (
            <li>
              <button type="button" disabled={pending} onClick={add} className="pressable flex h-36 w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-line px-1 text-center text-callout font-medium text-ink-2 hover:border-accent hover:text-accent">
                <Plus size={22} aria-hidden /> {items.length ? "Missed one" : "Outline one"}
              </button>
            </li>
          )}
        </ul>
      </div>

      {error && (
        <p className="flex gap-2 rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad" role="alert">
          <TriangleAlert size={18} className="shrink-0" aria-hidden /> {error}
        </p>
      )}
      {/* Always in reach, however many there are above it. */}
      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.25rem)] z-10 rounded-xl bg-bg shadow-[var(--shadow-float)] lg:bottom-4">
        <button type="button" className="btn-primary h-auto min-h-12 w-full py-2 text-body" disabled={pending || items.length === 0} onClick={save}>
          {pending ? (
            <>
              <Loader2 size={18} className="animate-spin" aria-hidden /> Saving {plural(items.length, "receipt")}…
            </>
          ) : (
            `Save ${plural(items.length, "receipt")}`
          )}
        </button>
      </div>
      <button type="button" className="btn-ghost h-auto min-h-11 w-full py-2 text-bad" disabled={pending} onClick={() => setDiscarding(true)}>
        Throw this photo away
      </button>

      <Sheet
        open={open && current >= 0}
        onClose={() => setOpen(false)}
        title={fixing?.isNew ? "Outline a receipt" : `Receipt ${current + 1}`}
        description={shown?.retake ? "This photo is used instead of the one with all of them." : "Drag each circle onto a corner of the receipt."}
        footer={
          <div className="grid grid-cols-[repeat(auto-fit,minmax(4.9rem,1fr))] gap-2">
            <button type="button" className="btn-secondary h-auto min-h-12 px-2 py-2 text-bad" disabled={sending} onClick={() => remove(current)}>
              <Trash2 size={17} aria-hidden /> Remove
            </button>
            {!shown?.retake && (
              <button type="button" className="btn-secondary h-auto min-h-12 px-2 py-2" disabled={sending} onClick={() => setItems(items.map((i, n) => (n === current ? { ...i, q: turn(i.q) } : i)))}>
                <RotateCcw size={17} aria-hidden /> Turn
              </button>
            )}
            <button type="button" className="btn-primary h-auto min-h-12 px-2 py-2" disabled={sending} onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        }
      >
        {camera.input}
        {fixing && shown && (
          <div className="space-y-3">
            {shown.retake ? (
              <div className="flex h-[46dvh] items-center justify-center rounded-2xl bg-surface-2 p-2">
                <img src={`${photo.url}?retake=${shown.retake}`} alt={`The new photo of receipt ${current + 1}`} className="max-h-full max-w-full rounded-lg object-contain" />
              </div>
            ) : (
              <>
                {hint && (
                  <div className="space-y-2.5 rounded-2xl bg-warn-soft p-3">
                    <p className="px-1 text-callout text-warn">{HINT[hint][1]}</p>
                    {takePhoto}
                  </div>
                )}
                <Corners key={fixing.key} photo={photo} q={shown.q} around={fixing.isNew ? null : fixing.from} onChange={(q) => setItems((l) => l.map((i) => (i.key === fixing.key ? { ...i, q } : i)))} />
                <div className="flex h-36 items-center justify-center rounded-xl bg-surface-2 p-2">
                  <CutOut pixels={pixels} q={shown.q} />
                </div>
              </>
            )}
            {sheetError && (
              <p className="rounded-xl bg-bad-soft px-4 py-2.5 text-callout text-bad" role="alert">
                {sheetError}
              </p>
            )}
            {!hint && takePhoto}
            {shown.retake && (
              <button type="button" className="btn-ghost h-auto min-h-11 w-full py-2" disabled={sending} onClick={() => setItems((l) => l.map((i) => (i.key === shown.key ? { ...i, retake: null } : i)))}>
                Go back to the first photo
              </button>
            )}
          </div>
        )}
      </Sheet>

      <Sheet
        open={discarding}
        onClose={() => setDiscarding(false)}
        title="Throw this photo away?"
        description="Nothing in it has been saved yet."
        footer={
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary h-auto min-h-12 py-2" onClick={() => setDiscarding(false)}>
              Keep it
            </button>
            <button
              type="button"
              className="btn-danger h-auto min-h-12 py-2"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await discardPhoto(id).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
                  setDiscarding(false);
                  if (!r.ok) return setError(r.error);
                  toast({ message: "Photo thrown away" });
                  router.replace("/scan");
                })
              }
            >
              Throw away
            </button>
          </div>
        }
      >
        <p className="text-callout text-ink-2">Take a new photo any time from Add.</p>
      </Sheet>
    </div>
  );
}

/** The part of the photo around one receipt, with a handle on each corner. */
function Corners({ photo, q, around, onChange }: { photo: Photo; q: Quad; around: Quad | null; onChange: (q: Quad) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ corner: number; dx: number; dy: number } | null>(null);
  useOwnTouches(box, () => drag.current !== null);
  // Stays put while corners move, so nothing slides under the finger.
  const [view] = useState(() => {
    if (!around) return { x: 0, y: 0, w: 1, h: 1 };
    const xs = around.map((p) => p[0]);
    const ys = around.map((p) => p[1]);
    const mx = (Math.max(...xs) - Math.min(...xs)) * 0.25;
    const my = (Math.max(...ys) - Math.min(...ys)) * 0.25;
    const x = Math.max(0, Math.min(...xs) - mx);
    const y = Math.max(0, Math.min(...ys) - my);
    return { x, y, w: Math.min(1, Math.max(...xs) + mx) - x, h: Math.min(1, Math.max(...ys) + my) - y };
  });
  const tilt = (view.w * photo.width) / (view.h * photo.height);

  function move(corner: number, x: number, y: number) {
    const next = q.map((p, i) => (i === corner ? ([clamp(x, view.x, view.x + view.w), clamp(y, view.y, view.y + view.h)] as const) : p)) as unknown as Quad;
    // Corners can't cross over each other.
    if (isUsable(next)) onChange(next);
  }
  const at = (e: React.PointerEvent): Point => {
    const r = box.current!.getBoundingClientRect();
    return [view.x + ((e.clientX - r.left) / r.width) * view.w, view.y + ((e.clientY - r.top) / r.height) * view.h];
  };

  return (
    // Room for the handles of a receipt at the very edge.
    <div className="px-5 py-3">
      <div ref={box} className="relative mx-auto" style={{ aspectRatio: tilt, width: `min(100%, ${42 * tilt}dvh)` }}>
        <div className="absolute inset-0 overflow-hidden rounded-xl bg-surface-2">
          <img src={photo.url} alt="" draggable={false} className="absolute max-w-none select-none" style={{ width: `${100 / view.w}%`, height: `${100 / view.h}%`, left: `${(-view.x / view.w) * 100}%`, top: `${(-view.y / view.h) * 100}%` }} />
          <svg viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
            <polygon points={points(q)} className="fill-accent/10 stroke-accent" strokeWidth={2.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
        {q.map(([x, y], i) => (
          <button
            key={i}
            type="button"
            aria-label={`${CORNERS[i]} corner. Arrow keys move it.`}
            className="group absolute flex size-11 -translate-1/2 cursor-grab touch-none items-center justify-center rounded-full active:cursor-grabbing"
            style={{ left: `${((x - view.x) / view.w) * 100}%`, top: `${((y - view.y) / view.h) * 100}%` }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              buzz("tick");
              const [px, py] = at(e);
              drag.current = { corner: i, dx: x - px, dy: y - py };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (d?.corner !== i) return;
              const [px, py] = at(e);
              move(i, px + d.dx, py + d.dy);
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
            onKeyDown={(e) => {
              const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
              if (!by) return;
              e.preventDefault();
              move(i, x + by[0]! * view.w * 0.01, y + by[1]! * view.h * 0.01);
            }}
          >
            {/* Hollow, so the paper's corner shows through. */}
            <span className="size-7 rounded-full border-[3px] border-accent bg-white/25 shadow-[0_0_0_1.5px_white] transition-transform group-active:scale-125" />
          </button>
        ))}
      </div>
    </div>
  );
}

type Pixels = { data: Uint8ClampedArray; width: number; height: number };

/** The shown photo as pixels, once, for cutting previews out of. */
function usePixels(url: string): Pixels | null {
  const [pixels, setPixels] = useState<Pixels | null>(null);
  useEffect(() => {
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (!live) return;
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      setPixels(ctx.getImageData(0, 0, canvas.width, canvas.height));
    };
    img.src = url;
    return () => {
      live = false;
    };
  }, [url]);
  return pixels;
}

function CutOut({ pixels, q }: { pixels: Pixels | null; q: Quad }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c || !pixels) return;
    const frame = requestAnimationFrame(() => {
      const out = cut({ data: pixels.data as unknown as Uint8Array, width: pixels.width, height: pixels.height, channels: 4 }, q, 420);
      c.width = out.width;
      c.height = out.height;
      c.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(out.data), out.width, out.height), 0, 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [pixels, q]);
  return <canvas ref={canvas} aria-hidden className="max-h-full max-w-full rounded-sm shadow-sm" />;
}
