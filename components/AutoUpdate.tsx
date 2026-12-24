"use client";

import { useEffect } from "react";
import { toast } from "@/components/Toaster";
import { isBusy } from "@/lib/client/busy";
import { arrived, moveTo, newerVersion, STALE_EVENT } from "@/lib/client/version";

/** Not asked more often than this, however often they come and go. */
const AGAIN = 20_000;
const EVERY = 3 * 60_000;
/** Untouched for this long, the page may reload under them. */
const IDLE = 60_000;

/**
 * Moves an open page to the latest version by itself: as someone comes back
 * to the app, or once they haven't touched it for a minute. Never in the
 * middle of something (lib/client/busy.ts). Opening another page gets the new
 * version anyway.
 */
export function AutoUpdate() {
  useEffect(() => {
    if (arrived()) toast({ message: "Updated to the latest version" });

    let latest: string | null = null;
    let askedAt = -Infinity;
    let touchedAt = Date.now();
    // The camera or a file picker is open, or was a moment ago: what it brings back goes to this page.
    let picking = false;
    const visible = () => document.visibilityState === "visible";
    const ask = async (wait = AGAIN) => {
      if (latest || !visible() || Date.now() - askedAt < wait) return;
      askedAt = Date.now();
      latest = await newerVersion();
    };
    const onBack = async () => {
      if (!visible()) return;
      const at = Date.now();
      await ask();
      // Already tapping about by the time the answer came: leave it for when they pause.
      if (latest && touchedAt <= at && !picking && !isBusy()) moveTo(latest);
    };
    const onTouch = () => {
      touchedAt = Date.now();
    };
    const onStale = () => void ask(0);
    const onPick = (e: Event) => {
      if (e.type === "pointerdown") picking = false; // Back on the page, whatever happened.
      else if (e.target instanceof HTMLInputElement && e.target.type === "file") picking = e.type === "click";
    };
    const picks = ["click", "change", "cancel", "pointerdown"] as const;
    for (const t of picks) addEventListener(t, onPick, { capture: true, passive: true });
    const timer = setInterval(async () => {
      await ask(EVERY);
      if (latest && visible() && Date.now() - touchedAt > IDLE && !picking && !isBusy()) moveTo(latest);
    }, 10_000);

    document.addEventListener("visibilitychange", onBack);
    addEventListener("pageshow", onBack);
    addEventListener(STALE_EVENT, onStale);
    const touches = ["pointerdown", "keydown", "input", "scroll"] as const;
    for (const t of touches) addEventListener(t, onTouch, { capture: true, passive: true });
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onBack);
      removeEventListener("pageshow", onBack);
      removeEventListener(STALE_EVENT, onStale);
      for (const t of touches) removeEventListener(t, onTouch, { capture: true });
      for (const t of picks) removeEventListener(t, onPick, { capture: true });
    };
  }, []);
  return null;
}
