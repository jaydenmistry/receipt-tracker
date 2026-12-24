const words = (q: string): string[] => q.trim().slice(0, 200).split(/\s+/).filter(Boolean).slice(0, 8);

/**
 * What's being typed in a search field, as one Postgres pattern per word. Each
 * has to be the start of a word, so half a word already finds something:
 * "chick" is on the way to chicken, but "ham" isn't in shampoo.
 */
export function wordStarts(q: string): string[] {
  return words(q).map((w) => (/^[\p{L}\p{N}]/u.test(w) ? "\\m" : "") + w.replace(/[^\p{L}\p{N}]/gu, "\\$&"));
}

export interface Found {
  /** The line on the receipt, or its note. */
  text: string;
  cents: number | null;
  /** Other lines that fit just as well. */
  more: number;
}

/**
 * Why a receipt turned up: "drill" finds The Home Depot because of the drill
 * on it. Nothing when the store's name says it already.
 */
export function whyFound(q: string, r: { store: string | null; notes: string | null; items: { description: string; normalizedName: string | null; totalCents: number }[] }): Found | null {
  const tests = words(q).map((w) => {
    // The full-text search takes "drills" for "drill" as well.
    const stem = w.length > 4 ? w.replace(/e?s$/i, "") : w;
    return new RegExp((/^[\p{L}\p{N}]/u.test(w) ? "(?<![\\p{L}\\p{N}])" : "") + stem.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"), "iu");
  });
  const left = tests.filter((t) => !t.test(r.store ?? ""));
  if (left.length === 0) return null;
  const score = (text: string) => left.filter((t) => t.test(text)).length;
  const scored = r.items.map((i) => ({ i, n: score(`${i.normalizedName ?? ""} ${i.description}`) }));
  const best = Math.max(0, ...scored.map((x) => x.n));
  const hits = scored.filter((x) => x.n === best && best > 0);
  if (hits[0]) return { text: hits[0].i.normalizedName || hits[0].i.description, cents: hits[0].i.totalCents, more: hits.length - 1 };
  return r.notes && score(r.notes) > 0 ? { text: r.notes.replace(/\s+/g, " ").trim(), cents: null, more: 0 } : null;
}
