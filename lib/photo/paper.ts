/** A part of a photo, as shares of its width and height. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Smaller than this share of the photo, the bright patch is a glare or a cup, not the receipt. */
const LEAST = 0.05;
/** The patch has to fill its rectangle about as well as a sheet of paper lying a little askew. */
const FILLS = 0.6;
/** How much brighter than the table, of 255. */
const STANDS_OUT = 24;

/**
 * Where the paper is in a photo of a receipt, so it can be shown as large as
 * the screen allows: the biggest patch that's bright and colourless. Null when
 * nothing stands out (a white table) or the paper fills the photo, and then
 * all of it is shown. Pure; a copy of about 200px is plenty.
 */
export function findPaper(px: ArrayLike<number>, width: number, height: number, channels = 4): Box | null {
  const n = width * height;
  if (width < 16 || height < 16) return null;
  // White paper is bright without a colour of its own; wood and cloth have one.
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [r, g, b] = [px[i * channels]!, px[i * channels + 1]!, px[i * channels + 2]!];
    raw[i] = 0.3 * r + 0.59 * g + 0.11 * b - 0.5 * (Math.max(r, g, b) - Math.min(r, g, b));
  }
  // Blurred a little, so lines of text don't cut the sheet into strips.
  const v = new Uint8Array(n);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const [xx, yy] = [x + dx, y + dy];
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
          sum += raw[yy * width + xx]!;
          count++;
        }
      v[y * width + x] = Math.max(0, Math.min(255, sum / count));
    }

  const t = otsu(v);
  // The largest patch above it.
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  let best: number[] = [];
  for (let start = 0; start < n; start++) {
    if (seen[start] || v[start]! <= t) continue;
    const patch: number[] = [];
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top > 0) {
      const i = stack[--top]!;
      patch.push(i);
      const x = i % width;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j < 0 || j >= n || seen[j] || v[j]! <= t) continue;
        seen[j] = 1;
        stack[top++] = j;
      }
    }
    if (patch.length > best.length) best = patch;
  }
  if (best.length < n * LEAST) return null;

  const cols = new Float32Array(width);
  const rows = new Float32Array(height);
  let inside = 0;
  for (const i of best) {
    cols[i % width]!++;
    rows[(i / width) | 0]!++;
    inside += v[i]!;
  }
  let all = 0;
  for (let i = 0; i < n; i++) all += v[i]!;
  const outside = n === best.length ? 255 : (all - inside) / (n - best.length);
  if (inside / best.length - outside < STANDS_OUT) return null;

  // A glare or a thumb touching the edge doesn't make the sheet any bigger.
  const [x0, x1] = bulk(cols);
  const [y0, y1] = bulk(rows);
  let within = 0;
  for (const i of best) {
    const x = i % width;
    const y = (i / width) | 0;
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) within++;
  }
  if (within / ((x1 - x0 + 1) * (y1 - y0 + 1)) < FILLS) return null;

  const pad = 0.03;
  const left = Math.max(0, x0 / width - pad);
  const upper = Math.max(0, y0 / height - pad);
  const box = { x: left, y: upper, w: Math.min(1, (x1 + 1) / width + pad) - left, h: Math.min(1, (y1 + 1) / height + pad) - upper };
  return box.w > 0.93 && box.h > 0.93 ? null : box;
}

/** The brightness that best tells two kinds of pixels apart. */
function otsu(v: Uint8Array): number {
  const hist = new Float64Array(256);
  for (const x of v) hist[x]!++;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i]!;
  let below = 0;
  let count = 0;
  let best = 0;
  let at = 127;
  for (let i = 0; i < 256; i++) {
    count += hist[i]!;
    if (count === 0 || count === v.length) continue;
    below += i * hist[i]!;
    const [a, b] = [below / count, (sum - below) / (v.length - count)];
    const between = count * (v.length - count) * (a - b) ** 2;
    if (between > best) [best, at] = [between, i];
  }
  return at;
}

/** From where to where most of it is, leaving out thin bits at the ends. */
function bulk(counts: Float32Array): [number, number] {
  const typical = [...counts].filter((c) => c > 0).sort((a, b) => a - b);
  const enough = (typical[Math.floor(typical.length * 0.7)] ?? 0) * 0.2;
  let a = 0;
  let b = counts.length - 1;
  while (a < b && counts[a]! < enough) a++;
  while (b > a && counts[b]! < enough) b--;
  return [a, b];
}
