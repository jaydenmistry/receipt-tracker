/**
 * Merchant matching key: "WAL-MART SUPERCENTER #1234" and "Walmart" should
 * land on the same merchant. Pure, client-safe.
 */

const SUFFIXES = /\b(inc|llc|ltd|corp|corporation|co|company|stores?|supercenter|superstore|market|#)\b/g;

export function merchantKey(name: string): string {
  let s = name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  s = s.replace(/&/g, " and ");
  s = s.replace(/#\s*\d+/g, " "); // store numbers "#1234"
  s = s.replace(/\b(store|str|location|loc|no\.?)\s*\d+\b/g, " ");
  s = s.replace(/\b\d{3,}\b/g, " "); // long digit runs (store ids, phone fragments)
  s = s.replace(/^the\s+/, "");
  s = s.replace(SUFFIXES, " ");
  s = s.replace(/[^a-z0-9]+/g, "");
  return s || name.toLowerCase().replace(/[^a-z0-9]+/g, "") || "unknown";
}

/** Tidy a display name: trim, collapse spaces, title-case SHOUTING names. */
export function tidyMerchantName(name: string): string {
  const t = name.trim().replace(/\s+/g, " ").replace(/\s*#\s*\d+$/, "");
  if (t.length > 3 && t === t.toUpperCase() && /[A-Z]/.test(t)) {
    return t
      .toLowerCase()
      .replace(/\b([a-z])/g, (m) => m.toUpperCase())
      .replace(/'S\b/g, "'s");
  }
  return t;
}
