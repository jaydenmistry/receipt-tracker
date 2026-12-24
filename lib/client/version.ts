"use client";

import { unstable_isUnrecognizedActionError } from "next/navigation";

/**
 * Pages stay open for days on a phone, across updates. An old page keeps
 * running its old code, and some of what it asks the server for is gone.
 */

const MINE = process.env.APP_VERSION;
const MOVED = "rt-moved";
export const STALE_EVENT = "rt-stale";

/** The build the server is running, if it isn't this page's. Null: it is, or there's no telling right now. */
export async function newerVersion(): Promise<string | null> {
  try {
    const res = await fetch("/api/version", { cache: "no-store" });
    const { version } = (await res.json()) as { version?: unknown };
    return res.ok && typeof version === "string" && version !== MINE ? version : null;
  } catch {
    return null; // Offline, or in the middle of the update.
  }
}

/** Loads this page again in the new version, at the same spot. False: that was tried already, so not in circles. */
export function moveTo(version: string): boolean {
  try {
    if (JSON.parse(sessionStorage.getItem(MOVED) ?? "{}").to === version) return false;
    sessionStorage.setItem(MOVED, JSON.stringify({ to: version, path: location.pathname + location.search, y: scrollY, told: false }));
  } catch {
    return false; // Without a note of it there's no way to tell it was tried.
  }
  location.reload();
  return true;
}

/** Whether this page was just loaded by `moveTo`: puts it back where it was. */
export function arrived(): boolean {
  try {
    const was = JSON.parse(sessionStorage.getItem(MOVED) ?? "null") as { path: string; y: number; told: boolean } | null;
    if (!was || was.told) return false;
    sessionStorage.setItem(MOVED, JSON.stringify({ ...was, told: true }));
    if (was.path === location.pathname + location.search) requestAnimationFrame(() => scrollTo(0, was.y));
    return true;
  } catch {
    return false;
  }
}

/** For the catch of a server action: if the server doesn't know it any more, this page is an old one. */
export function noticeStale(err: unknown): void {
  if (unstable_isUnrecognizedActionError(err)) dispatchEvent(new Event(STALE_EVENT));
}
