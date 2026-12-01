import { type AccountKind, type ChargeKind, classify, cleanDescription } from "@/lib/bank/describe";

/**
 * Reading any bank's CSV: find the columns by their names (or, with no names,
 * by what's in them), then turn rows into charges. Pure, and run in the
 * browser, so the file itself never reaches the server.
 */

export const MAX_ROWS = 5000;

/** Column positions. Amounts are one column, or money out and money in apart. */
export interface Columns {
  date: number;
  description: number;
  amount: number | null;
  debit: number | null;
  credit: number | null;
  /** "Sale", "Payment", "Debit": helps tell purchases from the rest. */
  type: number | null;
  /** The card a line belongs to, on files covering several. */
  card: number | null;
  /** Pending lines are skipped; they come back changed. */
  status: number | null;
  /** Whether `date` is when it was bought, not when it posted. */
  bought: boolean;
}

export interface Table {
  /** Column names, or null when the file has none. */
  header: string[] | null;
  rows: string[][];
  /** Tells one bank's layout from another's, to remember what was picked for it. */
  layout: string;
}

export interface ChargeRow {
  date: string;
  description: string;
  /** Positive is money out. */
  cents: number;
  kind: ChargeKind;
  last4: string | null;
}

export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const first = text.slice(0, 4000);
  const count = (c: string) => first.split(c).length;
  const sep = [",", ";", "\t"].sort((a, b) => count(b) - count(a))[0]!;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (ch === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += ch;
  }
  endRow();
  return rows;
}

// ─── Values ──────────────────────────────────────────────────────────────────

/** "$1,234.50", "(12.00)", "-3", "12.00-", "12.00 CR" → cents, keeping the sign as printed. */
export function parseAmount(raw: string): number | null {
  let s = raw.trim().replace(/[−–]/g, "-");
  if (!s) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(s)) {
    sign = -1;
    s = s.slice(1, -1);
  }
  if (/\bcr$/i.test(s)) sign = -sign;
  s = s.replace(/\b(cr|dr|usd)$/i, "").replace(/[$,\s]/g, "").replace(/^usd/i, "");
  if (s.endsWith("-")) s = `-${s.slice(0, -1)}`;
  if (/^[+-]/.test(s)) {
    if (s[0] === "-") sign = -sign;
    s = s.slice(1);
  }
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return Number.isSafeInteger(cents) && cents < 1_000_000_000 ? (cents === 0 ? 0 : sign * cents) : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function iso(y: number, m: number, d: number): string | null {
  const year = y < 100 ? 2000 + y : y;
  const t = new Date(Date.UTC(year, m - 1, d));
  if (year < 2000 || year > 2100 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return t.toISOString().slice(0, 10);
}

/** US order (month first) unless `dayFirst`. */
export function parseDate(raw: string, dayFirst = false): string | null {
  const s = raw.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\D|$)/.exec(s);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:\D|$)/.exec(s);
  if (m) return dayFirst ? iso(Number(m[3]), Number(m[2]), Number(m[1])) : iso(Number(m[3]), Number(m[1]), Number(m[2]));
  m = /^([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/i.exec(s);
  if (m && MONTHS.includes(m[1]!.toLowerCase())) return iso(Number(m[3]), MONTHS.indexOf(m[1]!.toLowerCase()) + 1, Number(m[2]));
  m = /^(\d{1,2})[ -]([a-z]{3})[a-z]*\.?[ -](\d{4}|\d{2})/i.exec(s);
  if (m && MONTHS.includes(m[2]!.toLowerCase())) return iso(Number(m[3]), MONTHS.indexOf(m[2]!.toLowerCase()) + 1, Number(m[1]));
  return null;
}

/** Every date in the file agrees with day-first, and at least one can't be month-first. */
function isDayFirst(dates: string[]): boolean {
  return dates.some((d) => !parseDate(d) && parseDate(d, true)) && !dates.some((d) => parseDate(d) && !parseDate(d, true));
}

// ─── Columns ─────────────────────────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const NAMES = {
  bought: ["transaction date", "trans date", "date of transaction", "purchase date", "tran date"],
  date: ["date", "posting date", "posted date", "post date", "date posted", "clearing date", "effective date", "booking date", "activity date", "transaction posted date"],
  description: ["description", "transaction description", "original description", "payee", "merchant", "merchant name", "name", "details", "transaction details", "narrative", "memo", "transaction"],
  amount: ["amount", "transaction amount", "amount usd", "billing amount", "net amount", "value"],
  debit: ["debit", "debits", "debit amount", "withdrawal", "withdrawals", "withdrawal amount", "money out", "paid out", "charges", "charge", "amount debit"],
  credit: ["credit", "credits", "credit amount", "deposit", "deposits", "deposit amount", "money in", "paid in", "payments", "payment", "amount credit"],
  type: ["type", "transaction type", "debit credit", "credit debit indicator", "dr cr", "transaction", "details"],
  card: ["card", "card no", "card number", "account", "account number", "card last 4", "last 4", "last four"],
  status: ["status", "transaction status"],
};

function find(header: string[], names: string[], taken: number[] = []): number | null {
  for (const n of names) {
    const i = header.findIndex((h, at) => h === n && !taken.includes(at));
    if (i !== -1) return i;
  }
  return null;
}

/** Columns recognised by name, or null when the date, description or amount isn't clear. */
export function columnsByName(names: string[], rows: string[][]): Columns | null {
  const h = names.map(norm);
  const bought = find(h, NAMES.bought);
  const date = bought ?? find(h, NAMES.date);
  const debit = find(h, NAMES.debit);
  const credit = find(h, NAMES.credit);
  const amount = find(h, NAMES.amount);
  if (date === null || (amount === null && debit === null && credit === null)) return null;
  const money = amount !== null ? [amount] : [debit, credit].filter((x): x is number => x !== null);
  const used = [date, ...money];
  // Some banks call the DEBIT/CREDIT column "Details" or "Transaction": a description says more than one of a few words.
  const wordy = (i: number) => new Set(rows.slice(0, 200).map((r) => r[i])).size > Math.min(6, Math.max(1, rows.length / 4)) || rows.slice(0, 200).some((r) => (r[i] ?? "").length > 14);
  const taken = [...used];
  let description = find(h, NAMES.description, taken);
  while (description !== null && !wordy(description)) {
    const next = find(h, NAMES.description, [...taken, description]);
    if (next === null) break;
    taken.push(description);
    description = next;
  }
  if (description === null) return null;
  used.push(description);
  return {
    date,
    description,
    amount,
    debit: amount === null ? debit : null,
    credit: amount === null ? credit : null,
    type: find(h, NAMES.type, used),
    card: find(h, NAMES.card, used),
    status: find(h, NAMES.status, used),
    bought: bought !== null,
  };
}

/** Files with no column names (Wells Fargo): one date column, one money column, and the longest text. */
export function columnsByContent(rows: string[][]): Columns | null {
  const sample = rows.slice(0, 50);
  const width = Math.max(0, ...sample.map((r) => r.length));
  const share = (i: number, ok: (v: string) => boolean) => sample.filter((r) => ok(r[i] ?? "")).length / Math.max(1, sample.length);
  const cols = Array.from({ length: width }, (_, i) => i);
  const date = cols.find((i) => share(i, (v) => parseDate(v) !== null || parseDate(v, true) !== null) > 0.9);
  const amount = cols.find((i) => i !== date && share(i, (v) => /\d/.test(v) && /[.,]\d{2}\D*$/.test(v) && parseAmount(v) !== null) > 0.9);
  const length = (i: number) => sample.reduce((s, r) => s + (r[i] ?? "").replace(/[^a-z]/gi, "").length, 0);
  const description = cols.filter((i) => i !== date && i !== amount).sort((a, b) => length(b) - length(a))[0];
  if (date === undefined || amount === undefined || description === undefined || length(description) < sample.length * 3) return null;
  return { date, description, amount, debit: null, credit: null, type: null, card: null, status: null, bought: false };
}

/** Splits off the column names, skipping a summary some banks print above them. */
export function readTable(cells: string[][]): Table {
  const looksLikeNames = (r: string[]) => {
    const h = r.map(norm);
    const has = (names: string[]) => h.some((x) => names.includes(x));
    return r.length >= 3 && has([...NAMES.date, ...NAMES.bought]) && has([...NAMES.amount, ...NAMES.debit, ...NAMES.credit]);
  };
  let at = cells.slice(0, 30).findIndex(looksLikeNames);
  // Names we don't know are still names: nothing in the row is a date or an amount, and the next row has both.
  if (at === -1) {
    const values = (r: string[] | undefined) => (r ?? []).filter((v) => parseDate(v) !== null || parseAmount(v) !== null).length;
    const width = Math.max(0, ...cells.slice(0, 30).map((r) => r.length));
    at = cells.slice(0, 30).findIndex((r, i) => r.length === width && values(r) === 0 && values(cells[i + 1]) >= 2);
  }
  const header = at === -1 ? null : cells[at]!;
  const rows = cells.slice(at + 1).filter((r) => r.length > 1);
  const layout = header ? header.map(norm).join("|") : `no names, ${rows[0]?.length ?? 0} columns`;
  return { header, rows, layout: layout.slice(0, 500) };
}

export function detectColumns(t: Table): Columns | null {
  return t.header ? columnsByName(t.header, t.rows) : columnsByContent(t.rows);
}

// ─── Rows ────────────────────────────────────────────────────────────────────

const IN = /\b(payment|thank you|autopay|refund|return|deposit|payroll|direct dep|credit|interest paid|zelle (payment )?from|cash ?back)\b/i;
const OUT = /\b(sale|purchase|debit|zelle (payment )?to|withdrawal|atm|fee|check)\b/i;

/** Whether one amount column prints money out as a minus. */
export function outIsNegative(t: Table, c: Columns, account: AccountKind): boolean {
  if (c.amount === null) return false;
  let votes = 0; // above zero: money out is negative
  for (const r of t.rows) {
    const v = parseAmount(r[c.amount] ?? "");
    if (!v) continue;
    const text = `${c.type !== null ? r[c.type] : ""} ${r[c.description] ?? ""}`;
    const isIn = IN.test(text);
    const isOut = OUT.test(text);
    // Words that say which way it went count for more than a card being mostly purchases.
    const out = isIn === isOut ? (account === "card" ? 1 : v < 0 ? 0.5 : -0.5) : isIn ? -4 : 4;
    if (account === "checking" && isIn === isOut) votes += 0.5; // checking accounts nearly always print money out as a minus
    else votes += v < 0 ? out : -out;
  }
  return votes > 0;
}

export interface ReadResult {
  rows: ChargeRow[];
  /** Lines left out because they're pending, or have no date or amount. */
  pending: number;
  unread: number;
}

export function readCharges(t: Table, c: Columns, account: AccountKind, negative: boolean): ReadResult {
  const out: ReadResult = { rows: [], pending: 0, unread: 0 };
  const dayFirst = isDayFirst(t.rows.map((r) => r[c.date] ?? "").filter(Boolean));
  // Amounts can all be plus, with only a DEBIT/CREDIT column saying which way they went.
  const typed = c.amount !== null && c.type !== null && !t.rows.some((r) => (parseAmount(r[c.amount!] ?? "") ?? 0) < 0) && t.rows.some((r) => /^(credit|cr|deposit)\b/i.test(r[c.type!] ?? "")) && t.rows.some((r) => /^(debit|dr|withdrawal)\b/i.test(r[c.type!] ?? ""));
  for (const r of t.rows) {
    if (c.status !== null && /pending/i.test(r[c.status] ?? "")) {
      out.pending++;
      continue;
    }
    const date = parseDate(r[c.date] ?? "", dayFirst);
    let cents: number | null;
    if (c.amount !== null) {
      const v = parseAmount(r[c.amount] ?? "");
      cents = v === null ? null : typed ? Math.abs(v) * (/^(credit|cr|deposit)\b/i.test(r[c.type!] ?? "") ? -1 : 1) : negative ? -v : v;
    } else {
      const debit = c.debit !== null ? parseAmount(r[c.debit] ?? "") : null;
      const credit = c.credit !== null ? parseAmount(r[c.credit] ?? "") : null;
      cents = debit ? Math.abs(debit) : credit ? -Math.abs(credit) : null;
    }
    if (!date || cents === null) {
      out.unread++;
      continue;
    }
    if (cents === 0) continue;
    const description = cleanDescription(r[c.description] ?? "");
    const digits = c.card !== null ? (r[c.card] ?? "").replace(/\D/g, "") : "";
    out.rows.push({ date, description, cents, kind: classify(description, cents, account, c.type !== null ? (r[c.type] ?? "") : ""), last4: digits.length >= 4 ? digits.slice(-4) : null });
  }
  return out;
}

/**
 * A mark that's the same whenever the same charge is uploaded again. Identical
 * charges on one day are told apart by their order, so both are kept.
 */
export function fingerprints(rows: Pick<ChargeRow, "date" | "description" | "cents" | "last4">[]): string[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const base = [r.date, r.cents, r.last4 ?? "", r.description.toLowerCase().replace(/[^a-z0-9]+/g, "")].join("|");
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return `${base}|${n}`;
  });
}

/** The card's last four digits in a file's name: "Chase4417_Activity20261201.csv". A lone year isn't one. */
export function last4InName(file: string): string | null {
  const s = file.replace(/(19|20)\d{2}[-_.]?\d{2}[-_.]?\d{2}/g, " ");
  return /[a-z](\d{4})(?!\d)/i.exec(s)?.[1] ?? /(?<!\d)(?!19|20)(\d{4})(?!\d)/.exec(s)?.[1] ?? null;
}
