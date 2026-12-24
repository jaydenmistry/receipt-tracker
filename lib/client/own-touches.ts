"use client";

import { type RefObject, useEffect, useRef } from "react";

/**
 * For a drag the app follows itself: tells the browser it's taken. Otherwise
 * Chrome counts a quick one as a flick of the page too, and swallows the next
 * tap, up to a second later, as the one that stops it. `mine` says whether
 * this touch is such a drag by now; any other scrolls as usual.
 */
export function useOwnTouches(on: RefObject<HTMLElement | null>, mine: () => boolean): void {
  const latest = useRef(mine);
  useEffect(() => {
    latest.current = mine;
  });
  useEffect(() => {
    const el = on.current;
    if (!el) return;
    const onMove = (e: TouchEvent) => {
      if (e.cancelable && latest.current()) e.preventDefault();
    };
    el.addEventListener("touchmove", onMove, { passive: false });
    return () => el.removeEventListener("touchmove", onMove);
  }, [on]);
}
