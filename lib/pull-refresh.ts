import { rubberband } from "@/lib/client/gesture";

/** Pulling down to refresh: where it works, and how it feels. Pure. */

/** Screens that show what's going on. Not where something is typed, drawn or chosen: there's nothing new to fetch there. */
const LIVE = [/^\/$/, /^\/receipts(\/[^/]+)?$/, /^\/review$/, /^\/budgets$/, /^\/insights$/, /^\/stores(\/[^/]+)?$/, /^\/items\/[^/]+$/, /^\/bank(\/receipts)?$/, /^\/payback(\/(?!people$)[^/]+)?$/, /^\/warranties$/, /^\/taxes$/, /^\/settings\/system$/];

export const canRefresh = (path: string): boolean => LIVE.some((x) => x.test(path.length > 1 ? path.replace(/\/+$/, "") : path));

/** Pulled this far, letting go refreshes. */
export const ARMED = 76;
/** Where the page waits while it does. */
export const RESTING = 84;

/** How far the page comes down for a finger that moved `dy`: nearly all the way at first, then it holds back. */
export const pulled = (dy: number): number => (dy <= 0 ? 0 : rubberband(dy, 300, 0.95));
