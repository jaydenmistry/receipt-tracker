"use client";

import { Expand } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ViewerPage } from "@/components/PhotoViewer";
import { type Box, findPaper } from "@/lib/photo/paper";

/** The size of the copy that's looked at to find the paper: quick on any phone. */
const LOOK_AT = 200;
const ALL: Box = { x: 0, y: 0, w: 1, h: 1 };
const papers = new Map<string, Box>();

/** Where the paper is on a photo. Undefined while it's being worked out; all of the photo if it can't be told. */
function usePaper(id: string): Box | undefined {
  const [paper, setPaper] = useState(() => papers.get(id));
  useEffect(() => {
    if (papers.has(id)) return;
    let live = true;
    const done = (box: Box | null) => {
      papers.set(id, box ?? ALL);
      if (live) setPaper(box ?? ALL);
    };
    const img = new Image();
    img.src = `/api/files/${id}/thumb`;
    img.decode().then(
      () => {
        const k = Math.min(1, LOOK_AT / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.naturalWidth * k);
        canvas.height = Math.round(img.naturalHeight * k);
        const c = canvas.getContext("2d", { willReadFrequently: true });
        if (!c) return done(null);
        c.drawImage(img, 0, 0, canvas.width, canvas.height);
        done(findPaper(c.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height));
      },
      () => done(null),
    );
    return () => {
      live = false;
    };
  }, [id]);
  return paper;
}

/** Where the full-screen photo should open: this point in the middle, and this share of the width across the screen. */
export interface PhotoFocus {
  x: number;
  y: number;
  w: number;
}

/**
 * A receipt's photo with the paper as wide as the card, so it can be read
 * without opening it: a photo is mostly table. What doesn't fit scrolls. With
 * `look`, an address that knows where the total is printed, it goes there and
 * runs a highlighter over it. Mount with a fresh key per photo.
 */
export function PaperPhoto({ page, alt, start, look, onOpen, className }: { page: ViewerPage; alt: string; /** What to show of a receipt that's longer than this is high. */ start: "top" | "total"; look: string | null; onOpen: (focus: PhotoFocus) => void; className: string }) {
  const paper = usePaper(page.id);
  const [{ spot, text }, setFound] = useState<{ spot: Box | null; text: Box | null }>({ spot: null, text: null });
  const box = useRef<HTMLDivElement>(null);
  const touched = useRef(false);

  useEffect(() => {
    if (!look) return;
    const stop = new AbortController();
    fetch(look, { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((r: { spot: Box | null; text: Box | null } | null) => r && setFound(r))
      .catch(() => {}); // It's a help, not a must.
    return () => stop.abort();
  }, [look]);

  // The part of the photo that's shown, always with the total on it. A sheet that looks like the table is found by its print.
  const sheet = paper === ALL && text ? text : paper;
  const view = sheet && spot ? reach(sheet, spot) : sheet;
  const size = { w: page.width ?? 3, h: page.height ?? 4 };
  const middle = view && spot ? (spot.y + spot.h / 2 - view.y) / view.h : null;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !view || touched.current) return;
    const at = (share: number) => share * el.scrollHeight - el.clientHeight / 2;
    if (middle !== null) el.scrollTo({ top: at(middle), behavior: el.dataset.shown && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto" });
    // The total is somewhere past the middle: below the items, above the card and the thank-you.
    else if (start === "total") el.scrollTop = at(0.7);
    el.dataset.shown = "true";
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `view` is the same as long as these are
  }, [sheet, middle, start]);

  const percent = (n: number) => `${n * 100}%`;
  return (
    <div className="relative w-full">
      <div ref={box} className={`flex flex-col overflow-y-auto rounded-xl bg-surface-2 ${className}`} onPointerDown={() => (touched.current = true)}>
        {view && (
          <button
            key={sheet === text ? "print" : "paper"}
            type="button"
            aria-haspopup="dialog"
            aria-label="View the photo full screen"
            // Whole lines, as wide as the screen.
            onClick={() => onOpen({ x: view.x + view.w / 2, y: spot ? spot.y + spot.h / 2 : view.y + view.h * (start === "top" ? 0.3 : 0.7), w: view.w })}
            className="fade-in relative my-auto block w-full shrink-0 cursor-zoom-in overflow-hidden"
            style={{ aspectRatio: `${view.w * size.w} / ${view.h * size.h}` }}
          >
            <img data-photo={page.id} src={`/api/files/${page.id}/display`} alt={alt} draggable={false} className="absolute max-w-none" style={{ width: percent(1 / view.w), height: percent(1 / view.h), left: percent(-view.x / view.w), top: percent(-view.y / view.h) }} />
            {spot && (
              <span
                aria-hidden
                data-spot
                className="marker absolute rounded-[3px]"
                style={{ left: percent((spot.x - view.x) / view.w - 0.015), top: percent((spot.y - spot.h * 0.25 - view.y) / view.h), width: percent(spot.w / view.w + 0.03), height: percent((spot.h * 1.5) / view.h) }}
              />
            )}
          </button>
        )}
      </div>
      <span aria-hidden className="pointer-events-none absolute right-1.5 bottom-1.5 flex size-9 items-center justify-center rounded-full bg-black/45 text-white opacity-80 backdrop-blur-md">
        <Expand size={16} />
      </span>
    </div>
  );
}

/** The smallest part of the photo with both in it. */
function reach(a: Box, b: Box): Box {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
