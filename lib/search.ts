/**
 * What's being typed in a search field, as one Postgres pattern per word. Each
 * has to be the start of a word, so half a word already finds something:
 * "chick" is on the way to chicken, but "ham" isn't in shampoo.
 */
export function wordStarts(q: string): string[] {
  return q
    .trim()
    .slice(0, 200)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8)
    .map((w) => (/^[\p{L}\p{N}]/u.test(w) ? "\\m" : "") + w.replace(/[^\p{L}\p{N}]/gu, "\\$&"));
}
