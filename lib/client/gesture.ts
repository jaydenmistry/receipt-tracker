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
