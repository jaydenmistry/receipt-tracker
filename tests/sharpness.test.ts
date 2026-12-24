import { describe, expect, it } from "vitest";
import { isBlurry, sharpness } from "@/lib/photo/sharpness";

const W = 480;
const H = 640;

/** Rows of short dark strokes on pale paper, about as big as print on a receipt. */
function print(ink = 40, paper = 235): Float32Array {
  const g = new Float32Array(W * H).fill(paper);
  let seed = 11;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  for (let y = 30; y < H - 30; y += 22)
    for (let x = 30; x < W - 30; x += 7) {
      const tall = rand() > 0.5 ? 12 : 7;
      if (rand() > 0.2) for (let j = 0; j < tall; j++) for (let i = 0; i < 2; i++) g[(y + j) * W + x + i] = ink;
      if (rand() > 0.5) for (let i = 0; i < 6; i++) g[(y + (rand() > 0.5 ? 0 : 6)) * W + x + i] = ink;
    }
  return g;
}

/** A box blur, three times over: close to what a lens does. */
function blur(g: Float32Array, r: number): Float32Array {
  let out = g;
  for (let pass = 0; pass < 3; pass++)
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
    ]) {
      const next = new Float32Array(out.length);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          let s = 0;
          for (let k = -r; k <= r; k++) s += out[Math.min(H - 1, Math.max(0, y + k * dy!)) * W + Math.min(W - 1, Math.max(0, x + k * dx!))]!;
          next[y * W + x] = s / (2 * r + 1);
        }
      out = next;
    }
  return out;
}

describe("sharpness", () => {
  it("lets a sharp photo through, and stops one where letters run together", () => {
    expect(isBlurry(sharpness(print(), W, H))).toBe(false);
    expect(isBlurry(sharpness(blur(print(), 3), W, H))).toBe(true);
  });
  it("goes down as blur goes up", () => {
    const s = [0, 1, 2, 3].map((r) => sharpness(r ? blur(print(), r) : print(), W, H)!);
    expect(s).toEqual([...s].sort((a, b) => b - a));
  });
  it("doesn't mind a dark photo or pale print", () => {
    expect(isBlurry(sharpness(print(10, 60), W, H))).toBe(false);
    expect(isBlurry(sharpness(print(150, 200), W, H))).toBe(false);
  });
  it("has no opinion without print", () => {
    expect(sharpness(new Float32Array(W * H).fill(200), W, H)).toBeNull();
    expect(isBlurry(null)).toBe(false);
  });
});
