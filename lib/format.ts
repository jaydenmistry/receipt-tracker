/** Pure formatting helpers, safe for client and server. Money is always integer cents. */

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usdWhole = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function money(cents: number | null | undefined, opts: { whole?: boolean } = {}): string {
  if (cents === null || cents === undefined) return "—";
  return (opts.whole ? usdWhole : usd).format(cents / 100);
}

/** "12.34", "$1,234.5", "(3.00)" → cents. Returns null when not a number. */
export function parseMoney(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input * 100) : null;
  let s = input.trim();
  if (s === "") return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[$,\s]/g, "");
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  }
  if (!/^\d*(\.\d{0,2})?$/.test(s) || s === "" || s === ".") return null;
  const [whole = "0", frac = ""] = s.split(".");
  const cents = Number.parseInt(whole || "0", 10) * 100 + Number.parseInt((frac + "00").slice(0, 2), 10);
  return negative ? -cents : cents;
}

export function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** Dates are stored as "YYYY-MM-DD" strings (no timezone games). */
export function formatDate(iso: string | null | undefined, style: "short" | "long" | "month" | "day" = "short"): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m) return iso;
  const date = new Date(Date.UTC(y, m - 1, d || 1));
  const opts: Intl.DateTimeFormatOptions =
    style === "long"
      ? { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }
      : style === "month"
        ? { month: "long", year: "numeric", timeZone: "UTC" }
        : style === "day"
          ? { month: "short", day: "numeric", timeZone: "UTC" }
          : { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" };
  return new Intl.DateTimeFormat("en-US", opts).format(date);
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function formatMonth(key: string): string {
  return formatDate(`${key}-01`, "month");
}

/** One letter for a person. In a family the second one is the surname's, so it's the same for everybody. */
export function initial(name: string): string {
  return [...name.trim()][0]?.toUpperCase() ?? "?";
}

/** A day in a list: "Today", "Yesterday", then "Wed 23" under its month's heading, or "Dec 23" (with the year, unless it's this one). */
export function formatDay(iso: string, today: string, underMonth = false): string {
  const ago = relativeDays(iso, today);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  const date = new Date(`${iso}T00:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...o, timeZone: "UTC" }).format(date);
  if (underMonth) return `${f({ weekday: "short" })} ${f({ day: "numeric" })}`;
  return f({ month: "short", day: "numeric", ...(iso.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) });
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function relativeDays(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}
