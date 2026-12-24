"use client";

import { useEffect } from "react";

/** How many parts of the page have something a reload would lose. */
let held = 0;

/** While `busy`, the page isn't reloaded or refreshed by itself: there's something unsaved in it. */
export function useBusy(busy: boolean): void {
  useEffect(() => {
    if (!busy) return;
    held += 1;
    return () => {
      held -= 1;
    };
  }, [busy]);
}

/** Someone is in the middle of something: unsaved work, an open sheet, or a field they're typing in. */
export function isBusy(): boolean {
  const at = document.activeElement;
  return held > 0 || document.querySelector("dialog[open]") !== null || (at instanceof HTMLElement && at.matches("input:not([type=checkbox], [type=radio]), textarea, select, [contenteditable=true]"));
}
