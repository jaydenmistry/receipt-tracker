/** The icons and colors a category can use (shared by the settings UI and its server actions). */

export const CATEGORY_ICON_NAMES = [
  "shopping-cart", "utensils", "house", "plug", "car", "fuel", "stethoscope", "baby", "shirt", "laptop", "sparkles", "spray-can",
  "paw-print", "gift", "heart-handshake", "graduation-cap", "briefcase", "plane", "ticket", "repeat", "receipt-text", "circle-ellipsis", "tag",
];

/**
 * The preset's palette, in hue order. It leaves out the reds (they read as
 * errors and "over budget"), the warning amber, and the accent blue (it means
 * "tap here"), so a category tile never looks like a status or a control.
 */
export const CATEGORY_COLORS = [
  "#db2777", "#be185d", "#c026d3", "#9333ea", "#7e22ce", "#7c3aed", "#4f46e5", "#0369a1", "#0284c7", "#0891b2", "#0f766e", "#0d9488",
  "#059669", "#16a34a", "#65a30d", "#a16207", "#f59e0b", "#ea580c", "#8b5e3c", "#64748b", "#475569", "#334155", "#94a3b8",
];

/**
 * The colour to draw a category's glyph or bar in: its own colour pushed toward
 * the theme's ink (--glyph-mix: darker in light mode, lighter in dark), so every
 * swatch keeps 3:1 against its tile and the page in both themes.
 */
export function categoryInk(color: string | null | undefined): string {
  return `color-mix(in oklab, ${color ?? "#64748b"}, var(--glyph-mix))`;
}
