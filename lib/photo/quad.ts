/**
 * The geometry of cutting receipts out of one photo. Pure and client-safe: the
 * screen draws the same outlines the server cuts along.
 */

/** A point on the photo, 0 to 1 across and down. */
export type Point = readonly [number, number];
/** A receipt's corners as it's read: top left, top right, bottom right, bottom left. So an upside-down one starts at the bottom right of the photo. */
export type Quad = readonly [Point, Point, Point, Point];

/** One receipt in a photo of several. */
export interface Outline {
  q: Quad;
  /** What may stop it being read. */
  problem: "blurry" | "cut_off" | "covered" | null;
  /** The photo taken of just this one, used instead of the cut-out. */
  retake: string | null;
}

export const MAX_RECEIPTS = 20;
/** Narrower than this, in the photo's own pixels, and small print starts to go missing. */
export const NARROW = 300;

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const cross = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);

/** Share of the photo it covers. */
export function area(q: Quad): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) sum += q[i]![0] * q[(i + 1) % 4]![1] - q[(i + 1) % 4]![0] * q[i]![1];
  return Math.abs(sum) / 2;
}

/** Four corners that go round clockwise without crossing: anything else can't be cut out. */
export function isUsable(q: Quad): boolean {
  if (q.length !== 4 || q.some((p) => p.length !== 2 || !p.every((n) => Number.isFinite(n) && n >= 0 && n <= 1))) return false;
  return q.every((_, i) => cross(q[i]!, q[(i + 1) % 4]!, q[(i + 2) % 4]!) > 1e-6) && area(q) >= 0.0005;
}

export function inside(q: Quad, [x, y]: Point): boolean {
  return q.every((a, i) => cross(a, q[(i + 1) % 4]!, [x, y]) >= 0);
}

/** Corners moved out from the middle a little, so a slightly tight outline doesn't cut off a total. */
export function grow(q: Quad, by = 0.02): Quad {
  const cx = q.reduce((s, p) => s + p[0], 0) / 4;
  const cy = q.reduce((s, p) => s + p[1], 0) / 4;
  return q.map(([x, y]) => [clamp(x + (x - cx) * by), clamp(y + (y - cy) * by)] as const) as unknown as Quad;
}

/** The same outline, read from the next corner round: turns the cut-out a quarter turn anticlockwise. */
export const turn = (q: Quad): Quad => [q[1], q[2], q[3], q[0]];

/** How big the cut-out is, in the photo's own pixels, at most `max` on its long side. */
export function cutSize(q: Quad, width: number, height: number, max = 4000): { width: number; height: number } {
  const len = (a: Point, b: Point) => Math.hypot((a[0] - b[0]) * width, (a[1] - b[1]) * height);
  const w = Math.max(len(q[0], q[1]), len(q[3], q[2]));
  const h = Math.max(len(q[1], q[2]), len(q[0], q[3]));
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/**
 * The map from the unit square to `to`, as [a b c; d e f; g h 1]: where a spot
 * on the flat receipt is on the photo. This is what undoes the camera's angle.
 */
export function homography(to: Quad): [number, number, number, number, number, number, number, number] {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = to;
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
}

/** Cuts the outline out of raw pixels, flat and upright. */
export function cut(src: { data: Uint8Array; width: number; height: number; channels: number }, q: Quad, max?: number): { data: Uint8Array; width: number; height: number } {
  const size = cutSize(q, src.width, src.height, max);
  const [a, b, c, d, e, f, g, h] = homography(q);
  const n = src.channels;
  const out = new Uint8Array(size.width * size.height * n);
  const mx = src.width - 1, my = src.height - 1;
  let o = 0;
  for (let j = 0; j < size.height; j++) {
    const v = (j + 0.5) / size.height;
    for (let i = 0; i < size.width; i++) {
      const u = (i + 0.5) / size.width;
      const w = g * u + h * v + 1;
      const x = Math.min(mx, Math.max(0, ((a * u + b * v + c) / w) * src.width - 0.5));
      const y = Math.min(my, Math.max(0, ((d * u + e * v + f) / w) * src.height - 0.5));
      const x0 = x | 0, y0 = y | 0;
      const fx = x - x0, fy = y - y0;
      const p = (y0 * src.width + x0) * n;
      const right = x0 < mx ? n : 0, down = y0 < my ? src.width * n : 0;
      for (let k = 0; k < n; k++) {
        const top = src.data[p + k]! * (1 - fx) + src.data[p + right + k]! * fx;
        const low = src.data[p + down + k]! * (1 - fx) + src.data[p + down + right + k]! * fx;
        out[o++] = top * (1 - fy) + low * fy + 0.5;
      }
    }
  }
  return { data: out, ...size };
}

/**
 * What was found, made safe to use: usable outlines only, each receipt once,
 * in reading order (rows from the top, left to right).
 */
export function tidy<T extends { q: Quad }>(found: readonly T[]): T[] {
  const middle = ({ q }: T): Point => [q.reduce((s, p) => s + p[0], 0) / 4, q.reduce((s, p) => s + p[1], 0) / 4];
  const kept: T[] = [];
  for (const raw of found) {
    const x = { ...raw, q: raw.q.map(([a, b]) => [clamp(a), clamp(b)] as const) as unknown as Quad };
    if (!isUsable(x.q)) continue;
    // The same one twice: each has the other's middle in it.
    if (kept.some((k) => inside(k.q, middle(x)) && inside(x.q, middle(k)))) continue;
    kept.push(x);
  }
  const rows: T[][] = [];
  for (const x of kept.sort((a, b) => middle(a)[1] - middle(b)[1])) {
    const row = rows.at(-1);
    const tall = ({ q }: T) => Math.max(...q.map((p) => p[1])) - Math.min(...q.map((p) => p[1]));
    if (row && middle(x)[1] - middle(row[0]!)[1] < tall(row[0]!) / 2) row.push(x);
    else rows.push([x]);
  }
  return rows.flatMap((r) => r.sort((a, b) => middle(a)[0] - middle(b)[0])).slice(0, MAX_RECEIPTS);
}
