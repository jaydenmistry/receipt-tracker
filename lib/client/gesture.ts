/** Shared maths for hand-tracked gestures (Pointer Events, not Motion's drag). */

/** Movement before a touch counts as a drag in either direction. */
export const SLOP = 10;

/** Where a throw at `v` px/s comes to rest, like scroll deceleration. */
export const project = (v: number, rate = 0.998) => ((v / 1000) * rate) / (1 - rate);

/** Past an edge the element follows less and less: resistance, not a wall. */
export function rubberband(over: number, dimension: number, k = 0.55): number {
  const a = Math.abs(over);
  return Math.sign(over) * ((a * dimension * k) / (dimension + k * a));
}

export interface Sample {
  t: number;
  v: number;
}

/** Release speed in px/s over the last ~120ms; 0 if the finger had stopped or the samples are too close to trust. */
export function releaseVelocity(samples: readonly Sample[], now: number): number {
  const recent = samples.filter((p) => now - p.t < 120);
  const first = recent[0];
  const last = samples[samples.length - 1];
  if (!first || !last || last.t - first.t < 24) return 0;
  return ((last.v - first.v) / (last.t - first.t)) * 1000;
}

/**
 * A long press just opened something, and it may be under the finger by now:
 * letting go mustn't press it, nor bring up the browser's own menu. Lasts
 * until the next touch.
 */
export function ignoreRelease(): void {
  const types = ["click", "contextmenu", "selectstart"];
  const stop = (e: Event) => {
    // From a key or a screen reader, not from this finger.
    if (e.type === "click" && (e as MouseEvent).detail === 0) return;
    e.preventDefault();
    e.stopPropagation();
  };
  for (const t of types) addEventListener(t, stop, true);
  addEventListener("pointerdown", () => types.forEach((t) => removeEventListener(t, stop, true)), { capture: true, once: true });
}

/** Dragged past this share of its width, a row's action happens on letting go. */
export const ACT_AT = 0.6;

export type RowSwipe = "leading" | "trailing" | "open-leading" | "open-trailing" | "close";

/**
 * What letting go of a swiped row does. A flick only ever opens or closes it:
 * an action takes dragging the row most of the way there, and not on its way
 * back. `open` is how far it sits open.
 */
export function rowSwipe(at: number, v: number, width: number, open: number, has: { leading: boolean; trailing: boolean }): RowSwipe {
  const back = at > 0 ? v < -150 : v > 150;
  if (!back && has.trailing && at <= -width * ACT_AT) return "trailing";
  if (!back && has.leading && at >= width * ACT_AT) return "leading";
  const projected = at + project(v, 0.99);
  if (has.trailing && at < 0 && projected < -open / 2) return "open-trailing";
  if (has.leading && at > 0 && projected > open / 2) return "open-leading";
  return "close";
}
