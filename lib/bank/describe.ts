import { merchantKey, tidyMerchantName } from "@/lib/merchants";

/**
 * Making sense of what a bank prints for a charge: "SQ *DANCING GOATS COFFE
 * ATLANTA GA". Pure, client-safe: files are read in the browser.
 */

export type AccountKind = "card" | "checking";
/** purchase and refund want a receipt; the rest is set aside. */
export type ChargeKind = "purchase" | "refund" | "transfer" | "fee" | "income";
export const CHARGE_KINDS = ["purchase", "refund", "transfer", "fee", "income"] as const;

/** One line, without card, account, phone or reference numbers. */
export function cleanDescription(raw: string): string {
  const s = raw
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    // Digits in groups: a phone, card or account number, however it's spaced or masked.
    .replace(/[Xx*•]*\d(?:[ .-]?[\dXx*•]){6,}/g, " ")
    .replace(/[Xx*•]{2,}\d{2,}/g, " ")
    .replace(/\d{5,}/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  return s || "No description";
}

/** Words a bank or payment service puts in front of the store. */
const PREFIX =
  /^(?:(?:pos|debit card|check ?card|visa|recurring|card|online|web|purchase|pre-?authorized|authorized|withdrawal|debit|payment to|ach|electronic|pmt)\s+)*(?:(?:purchase|debit|pmt|payment|withdrawal)\s+)?(?:authorized )?(?:on \d{1,2}\/\d{1,2}\s+|\d{1,2}\/\d{1,2}\s+|\d{4}\s+)?/i;
const SERVICE = /^(?:sq|tst|py|sp|dd|ic|cke|bt|fs|gdp|paypal|pp|zsk|google|apl|toast|sumup|clover|in)\s*\*+\s*/i;
/** Shortenings that share no beginning with the store's name. */
const SHORT: [RegExp, string][] = [
  [/^(amzn|amazon)\b.*/i, "Amazon"],
  [/^(wal-?mart|wm supercenter)\b.*/i, "Walmart"],
  [/^(mcdonald'?s?)\b.*/i, "McDonald's"],
  [/^cvs\b.*/i, "CVS Pharmacy"],
];
const STATE = /\s+(A[LKZR]|C[AOT]|D[CE]|FL|GA|HI|I[DLNA]|K[SY]|LA|M[EDAINSOT]|N[EVHJMYCD]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[TA]|W[AVIY])(?:\s+(?:us|usa))?$/i;

/** The part that names the store, city and all: "DANCING GOATS COFFE ATLANTA". */
function storePart(description: string): string {
  let s = description.trim();
  const plain = s.replace(PREFIX, "").trim();
  if (plain.length >= 3) s = plain;
  s = s.replace(SERVICE, "");
  for (const [re, name] of SHORT) if (re.test(s)) return name;
  // Whatever follows a star now is an order number or a plan name.
  s = s.replace(/\*.*$/, "");
  s = s.replace(/\b(?:https?:\/\/|www\.)/gi, "").replace(/\.(?:com|net|org)\b.*$/i, "");
  s = s.replace(STATE, "");
  return s.trim() || description.trim();
}

/** The same store charging the same way gives the same key. */
export function bankKey(description: string): string {
  const s = storePart(description).replace(/\b[a-z]?-?\d+\b/gi, " ");
  return merchantKey(s).slice(0, 80);
}

/** A first guess at the store's name, for someone to correct. */
export function guessStore(description: string): string {
  const s = storePart(description)
    .replace(/#?\s*\b[a-z]?-?\d{2,}\b.*$/i, "")
    .trim();
  return tidyMerchantName(s.length >= 2 ? s : description).slice(0, 100);
}

const letters = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/['’\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const pairs = (s: string) => Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2));

/** How much a bank's wording looks like a store's name, 0 to 1. */
export function nameScore(description: string, store: string): number {
  const bank = bankKey(description);
  const name = merchantKey(store);
  if (bank === "unknown" || name === "unknown") return 0;
  if (bank === name) return 1;
  // "krogeratlanta" starts with "kroger". Two letters (BP, HM) have to be a word of their own.
  const words = letters(storePart(description)).split(/\s+/);
  if (name.length < 3) return words[0] === name ? 1 : 0;
  if (bank.startsWith(name)) return name.length >= 4 || words[0] === name ? 1 : 0.6;
  // Banks cut names short: "DANCING GOATS COFFE".
  if (bank.length >= 5 && name.startsWith(bank)) return 0.95;
  if (name.length >= 5 && bank.includes(name)) return 0.9;
  const first = letters(store.replace(/^the\s+/i, "")).split(/\s+/)[0] ?? "";
  if (first.length >= 4 && words[0] === first) return 0.75;
  // Letters in common, for spellings in between ("Trader Joe's" and "TRADER JOE S").
  const a = pairs(bank.slice(0, name.length + 2));
  const b = pairs(name);
  if (a.length < 4 || b.length < 4) return 0;
  const left = [...b];
  let hit = 0;
  for (const p of a) {
    const i = left.indexOf(p);
    if (i !== -1) {
      left.splice(i, 1);
      hit++;
    }
  }
  const dice = (2 * hit) / (a.length + b.length);
  return dice >= 0.6 ? Math.min(0.85, dice) : 0;
}

const PAYMENT = /\b(auto\s?-?pay(ment)?|payment (thank|received|-|–)|thank you|e-?payment|epay|online payment|mobile payment|bill ?pay(ment)?|directpay|card(member)? serv|credit c(a)?rd|crd|cardpymt)\b|payment$/i;
/** A card's bill, paid from checking: its purchases are on the card's own file. */
const CARD_BILL = /\b(credit c(a)?rd|crd|card(member)? serv|cardpymt|(chase|citi|amex|american express|discover|capital one|barclays?|bk of amer|synchrony|apple ?card)\b.{0,20}\b(auto ?pay|e-?pay|pay|pmt|pymt|e-?payment|payment))\b/i;
const TRANSFER = /\b(transfer|xfer|zelle|venmo|cash ?app|apple cash|atm|cash withdrawal|wire|savings|robinhood|fidelity|vanguard|schwab|coinbase|withdrawal made in a branch)\b/i;
const FEE = /\b(interest (charge|on)|(annual|late|overdraft|service|maintenance|foreign transaction|cash advance|membership|atm|monthly) fee|finance charge|purchase interest)\b/i;
const REWARD = /\b(statement credit|cash ?back|reward|redemption|bonus)\b/i;

/** What a line is. `cents` is money out when positive. */
export function classify(description: string, cents: number, account: AccountKind, type = ""): ChargeKind {
  const all = `${type} ${description}`;
  if (cents > 0) {
    if (FEE.test(all)) return "fee";
    if (account === "checking" && (CARD_BILL.test(all) || TRANSFER.test(all))) return "transfer";
    return "purchase";
  }
  if (account === "checking") {
    if (/\b(refund|return|reversal|purchase return)\b/i.test(all)) return "refund";
    return TRANSFER.test(all) && !/zelle|venmo|cash ?app/i.test(all) ? "transfer" : "income";
  }
  if (PAYMENT.test(all) || /^payment$/i.test(type.trim()) || TRANSFER.test(all)) return "transfer";
  if (REWARD.test(all)) return "income";
  return "refund";
}
