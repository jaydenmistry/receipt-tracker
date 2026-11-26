/**
 * Telling when two receipt lines are the same product. Pure, client-safe.
 *
 * Two keys: the store's own wording ("GV 2% MLK GAL"), steady from visit to
 * visit at one store, and the readable name with its size ("2% milk, 1 gal"),
 * which works across stores.
 */

const UNITS = {
  oz: "oz",
  fl_oz: "fl oz",
  lb: "lb",
  g: "g",
  kg: "kg",
  ml: "ml",
  l: "L",
  pt: "pt",
  qt: "qt",
  gal: "gal",
  ct: "ct",
} as const;

export type Unit = keyof typeof UNITS;
export const UNIT_KEYS = Object.keys(UNITS) as [Unit, ...Unit[]];

const UNIT_WORDS: Record<string, Unit> = {
  oz: "oz", ounce: "oz", ounces: "oz",
  floz: "fl_oz",
  lb: "lb", lbs: "lb", pound: "lb", pounds: "lb",
  g: "g", gram: "g", grams: "g",
  kg: "kg",
  ml: "ml",
  l: "l", liter: "l", liters: "l", litre: "l",
  pt: "pt", pint: "pt",
  qt: "qt", quart: "qt",
  gal: "gal", gallon: "gal", gallons: "gal",
  ct: "ct", count: "ct", pk: "ct", pack: "ct",
};

const SIZE = /(\d+(?:\.\d+)?)[\s-]*(fl\.?\s*oz|ounces?|oz|pounds?|lbs?|grams?|kg|g|ml|liters?|litre|l|pints?|pt|quarts?|qt|gallons?|gal|count|ct|pack|pk)\b\.?/gi;

export interface Size {
  size: number;
  unit: Unit;
}

/** The size in a name, when there is exactly one ("12 pack, 12 fl oz" says two things, so neither). */
export function parseSize(text: string): Size | null {
  const t = text.replace(/\bhalf[\s-]gal(lon)?\b/gi, "0.5 gal").replace(/\bdozen\b/gi, "12 ct");
  const found = [...t.matchAll(SIZE)];
  if (found.length !== 1) return null;
  const size = Number(found[0]![1]);
  const unit = UNIT_WORDS[found[0]![2]!.toLowerCase().replace(/[.\s]/g, "")];
  return size > 0 && unit ? { size, unit } : null;
}

/** The name without its size: "2% milk, 1 gallon" → "2% milk". */
export function stripSize(text: string): string {
  if (!parseSize(text)) return text.trim();
  const t = text.replace(/\bhalf[\s-]gal(lon)?\b/gi, " ").replace(/\bdozen\b/gi, " ").replace(SIZE, " ");
  return t.replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").replace(/[\s,;-]+$/, "").replace(/\s+,/g, ",").trim() || text.trim();
}

const plain = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

/** "Whole milk" and "Milk, whole" are the same; "Bananas" and "banana" too. The size is part of it. */
export function nameKey(name: string, size: Size | null): string {
  const words = plain(name)
    .replace(/['’]/g, "")
    .split(/[^a-z0-9%]+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .sort();
  if (words.length === 0) return "";
  return `${words.join(" ")}|${size ? `${size.size}${size.unit}` : ""}`;
}

/** Lines that name a department, not a product: matching on them would mix unrelated things. */
const GENERIC = new Set(["grocery", "produce", "item", "items", "misc", "miscellaneous", "merchandise", "general", "general merchandise", "dept", "department", "food", "non food", "nonfood", "taxable", "taxable item", "meat", "dairy", "bakery", "deli", "sale", "open item"]);

export function wordingKey(description: string): string | null {
  const s = plain(description)
    .replace(/\b\d+\s*(@|for|x)\s*\$?\d+(\.\d+)?/g, " ") // "2 @ 3.29"
    .replace(/\b\d{5,}\b/g, " ") // UPC and item numbers
    .replace(/[^a-z0-9%&.]+/g, " ")
    .replace(/\s+[fntxohs]$/i, "") // the tax flag at the end of the line
    .trim();
  if (s.length < 3 || !/[a-z]/.test(s) || GENERIC.has(s.replace(/\s*\d+$/, ""))) return null;
  return s;
}

export function formatSize(size: number | null, unit: string | null): string | null {
  if (!size || !unit || !(unit in UNITS)) return null;
  // Sold by weight: the price is per pound, not for a one-pound pack.
  if (size === 1 && (unit === "lb" || unit === "kg")) return `per ${UNITS[unit]}`;
  return `${Number(size.toFixed(2))} ${UNITS[unit as Unit]}`;
}

/** What one of them cost: what was paid, divided by how many (or by the weight). */
export function unitPrice(totalCents: number, quantity: number): number | null {
  if (totalCents <= 0 || !(quantity > 0)) return null;
  return Math.round(totalCents / quantity);
}
