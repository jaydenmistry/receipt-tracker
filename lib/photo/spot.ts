import type { Word } from "@/lib/ocr";

/** "TOTAL" as recognised off a crumpled receipt, but not "SUBTOTAL". */
const TOTAL = /^[^a-z0-9]*t[o0]t[a4][l1i|][^a-z]*$/i;
const digits = (s: string) => s.replace(/\D/g, "");

/** How far off two words are from standing side by side. A receipt lying a little askew has one end of a line higher than the other. */
const apart = (a: Word, b: Word) => Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)) / (Math.max(a.h, b.h) * 0.6 + Math.abs(a.x - b.x) * 0.06);

const around = (a: Word, b: Word): Word => {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { text: a.text + b.text, line: a.line, x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/**
 * Where a receipt's total is printed. The amount beside "TOTAL" if it's there,
 * then the amount anywhere (the last one: it's repeated by the card), then
 * just the word, so someone can see for themselves what stands next to it.
 */
export function spotTotal(words: readonly Word[], cents: number | null): Word | null {
  const want = cents === null ? null : String(Math.abs(cents)).padStart(3, "0");
  // "39." and "37" come apart sometimes.
  const pieces = [...words, ...words.flatMap((a, i) => (words[i + 1]?.line === a.line && words[i + 1]!.x - (a.x + a.w) < a.h ? [around(a, words[i + 1]!)] : []))];
  const amounts = pieces.filter((w) => digits(w.text) === want && !/[a-z]{2}/i.test(w.text));
  const labels = words.filter((w) => TOTAL.test(w.text));
  // On the word's own line; or the nearest to it, when the gap between them has split the line in two.
  const beside = labels.flatMap((l) => amounts.filter((a) => a.x > l.x).map((a) => ({ a, off: a.line === l.line ? 0 : apart(a, l) }))).filter((x) => x.off < 1);
  const nearest = Math.min(...beside.map((x) => x.off));
  // Without its point it's only an amount if it's where the total goes.
  const pick = beside.filter((x) => x.off === nearest).at(-1)?.a ?? amounts.filter((a) => /\d[.,]\s?\d{2}\D*$/.test(a.text)).at(-1) ?? labels.at(-1);
  if (!pick) return null;
  // The number by itself, if it was also found together with a neighbour.
  return amounts.find((a) => a !== pick && a.line === pick.line && a.x >= pick.x && a.x + a.w <= pick.x + pick.w) ?? pick;
}

/**
 * Around everything that's written, for a sheet that can't be told from the
 * table it's on. Stray letters seen in the grain of the table don't count.
 * Null when it's too little to go by.
 */
export function aroundText(words: readonly Word[]): { x: number; y: number; w: number; h: number } | null {
  const real = words.filter((w) => w.text.replace(/[^\p{L}\p{N}]/gu, "").length >= 3);
  if (real.length < 8) return null;
  const at = (values: number[], share: number) => values.sort((a, b) => a - b)[Math.round((values.length - 1) * share)]!;
  const [x0, x1] = [at(real.map((w) => w.x), 0.04), at(real.map((w) => w.x + w.w), 0.96)];
  const [y0, y1] = [at(real.map((w) => w.y), 0.02), at(real.map((w) => w.y + w.h), 0.98)];
  const pad = (x1 - x0) * 0.07;
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
}
