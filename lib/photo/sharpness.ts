/**
 * Whether a photo of a receipt is too blurry to read, worked out on the phone
 * while the paper is still at hand. Pure, so it can be tested.
 *
 * Blur takes away the finest detail first. So: look at the parts of the photo
 * with the most going on (print, not the table around it), and compare how
 * much changes from one pixel to the next with how much changes over a few.
 * Being a ratio, it doesn't care how dark the photo is or how pale the print.
 */

/** Below this, letters run together. Measured on receipts blurred step by step (tests/sharpness.test.ts). */
export const BLURRY = 0.14;

const TILE = 32;

/** Grey levels, row by row. 0 (nothing fine left) to about 1; null when there's no print to judge by. */
export function sharpness(grey: ArrayLike<number>, width: number, height: number): number | null {
  const tiles: { fine: number; coarse: number }[] = [];
  for (let ty = 4; ty + TILE + 4 <= height; ty += TILE)
    for (let tx = 4; tx + TILE + 4 <= width; tx += TILE) {
      let fine = 0;
      let coarse = 0;
      for (let y = ty; y < ty + TILE; y += 2)
        for (let x = tx; x < tx + TILE; x += 2) {
          const i = y * width + x;
          const c = 2 * grey[i]!;
          // The second difference one pixel away, and four: across and down.
          fine += (grey[i - 1]! + grey[i + 1]! - c) ** 2 + (grey[i - width]! + grey[i + width]! - c) ** 2;
          coarse += (grey[i - 4]! + grey[i + 4]! - c) ** 2 + (grey[i - 4 * width]! + grey[i + 4 * width]! - c) ** 2;
        }
      tiles.push({ fine, coarse });
    }
  // The busiest tenth. A plain wall has none worth the name.
  const busy = tiles.sort((a, b) => b.coarse - a.coarse).slice(0, Math.max(4, Math.ceil(tiles.length / 10)));
  const coarse = busy.reduce((s, t) => s + t.coarse, 0);
  if (busy.length === 0 || coarse / (busy.length * (TILE / 2) ** 2 * 2) < 12) return null;
  return Math.sqrt(busy.reduce((s, t) => s + t.fine, 0) / coarse);
}

export const isBlurry = (s: number | null): boolean => s !== null && s < BLURRY;
