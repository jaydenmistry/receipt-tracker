/**
 * Heuristic receipt parsing for the local-OCR fallback. Deliberately modest:
 * it finds the merchant, date and money totals well enough to file a receipt
 * provisionally until Claude re-reads it. Pure, unit-tested.
 */

export interface OcrParsed {
  merchantName: string | null;
  purchaseDate: string | null;
  subtotalCents: number | null;
  taxCents: number | null;
  totalCents: number | null;
  cardLast4: string | null;
}

const AMOUNT = /(-?\$?\s?\d{1,3}(?:,\d{3})*\.\d{2})(?!\d)/g;

function amounts(line: string): number[] {
  const out: number[] = [];
  for (const m of line.matchAll(AMOUNT)) {
    const v = Number.parseFloat(m[1]!.replace(/[$,\s]/g, ""));
    if (Number.isFinite(v)) out.push(Math.round(v * 100));
  }
  return out;
}

function lastAmount(line: string): number | null {
  const a = amounts(line);
  return a.length ? a[a.length - 1]! : null;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function monthDate(word: string, day: number, year: number): string | null {
  const m = MONTHS[word.slice(0, 3).toLowerCase()];
  return m ? iso(year, m, day) : null;
}

export function findDate(text: string): string | null {
  // 12/14/2026, 12-14-26, 2026-12-14, Dec 14 2026, 14 Dec 2026
  const patterns: [RegExp, (m: RegExpMatchArray) => string | null][] = [
    [/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/, (m) => iso(+m[1]!, +m[2]!, +m[3]!)],
    [/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/, (m) => iso(+m[3]!, +m[1]!, +m[2]!)],
    [/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{2,4})\b/, (m) => monthDate(m[1]!, +m[2]!, +m[3]!)],
    [/\b(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{2,4})\b/, (m) => monthDate(m[2]!, +m[1]!, +m[3]!)],
  ];
  for (const line of text.split("\n")) {
    for (const [re, fn] of patterns) {
      const m = line.match(re);
      if (m) {
        const d = fn(m);
        if (d) return d;
      }
    }
  }
  return null;
}

const NOT_MERCHANT = /(receipt|welcome|thank|store\s*#|tel|phone|www\.|\.com|^\d|cashier|register|transaction|order)/i;

export function parseOcrText(text: string): OcrParsed {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  let merchantName: string | null = null;
  for (const l of lines.slice(0, 6)) {
    const letters = l.replace(/[^A-Za-z]/g, "");
    if (letters.length >= 3 && !NOT_MERCHANT.test(l) && amounts(l).length === 0) {
      merchantName = l.replace(/[^\w&'.\- ]/g, "").trim() || null;
      break;
    }
  }

  let totalCents: number | null = null;
  let subtotalCents: number | null = null;
  let taxCents: number | null = null;
  for (const l of lines) {
    const lower = l.toLowerCase();
    if (/sub\s*-?\s*total/.test(lower)) {
      subtotalCents = lastAmount(l) ?? subtotalCents;
    } else if (/\b(total|amount due|balance due|grand total|amount)\b/.test(lower) && !/(savings|saved|items|tax)/.test(lower)) {
      const v = lastAmount(l);
      if (v !== null) totalCents = totalCents === null ? v : Math.max(totalCents, v);
    } else if (/\b(tax|hst|gst|vat)\b/.test(lower)) {
      taxCents = lastAmount(l) ?? taxCents;
    }
  }
  if (totalCents === null) {
    // Fall back to the largest amount on the receipt.
    const all = lines.flatMap(amounts).filter((v) => v > 0);
    totalCents = all.length ? Math.max(...all) : null;
  }

  const card = text.match(/(?:\*{2,}|x{2,}|ending(?: in)?|acct\s*#?)\s*(\d{4})\b/i);

  return {
    merchantName,
    purchaseDate: findDate(text),
    subtotalCents,
    taxCents,
    totalCents,
    cardLast4: card ? card[1]! : null,
  };
}
