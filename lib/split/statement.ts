import { formatDate, money } from "@/lib/format";
import type { Balance, BalanceLine, Side } from "./index";

/** Words for balances and payments. Pure and client-safe. */

export const METHODS = { zelle: "Zelle", cash: "Cash", other: "Other" } as const;

const owe = (s: Side) => (s.plural ? "owe" : "owes");

/** "Sam owes you" · "You owe Sam" · "Sam owes Alex" · "Even with Sam". */
export function owesText(b: Pick<Balance, "me" | "other" | "net">, mine: boolean): string {
  const [me, other] = [b.me.short, b.other.short];
  if (b.net === 0) return mine ? `Even with ${other}` : `${me} and ${other} are even`;
  if (b.net > 0) return `${other} ${owe(b.other)} ${mine ? "you" : me}`;
  return mine ? `You owe ${other}` : `${me} ${owe(b.me)} ${other}`;
}

/** What a line is, seen from `me`: the store, or who paid whom. */
export function lineTitle(l: BalanceLine, b: Pick<Balance, "me" | "other">, mine: boolean): string {
  if (l.kind === "receipt") return l.hidden ? "Private receipt" : (l.store ?? "Unknown store");
  const [me, other] = [b.me.short, b.other.short];
  return l.cents < 0 ? `${other} paid ${mine ? "you" : me}` : `${mine ? "You" : me} paid ${other}`;
}

/** "for Liv", for someone's things that whoever owes covers: they'd wonder what it was. */
export function forText(l: BalanceLine, mine: boolean): string | null {
  const names = l.coveredFor.map((p) => (mine && p.me ? "you" : p.short));
  return names.length ? `for ${new Intl.ListFormat("en-US").format(names)}` : null;
}

/** The balance as a message to send: names rather than "you", since someone else reads it. */
export function statementText(b: Balance, date: string): string {
  const head = b.net === 0 ? `${owesText(b, false)}.` : `${owesText(b, false)} ${money(Math.abs(b.net))} as of ${formatDate(date)}.`;
  // Amounts are what each line adds to that debt.
  const sign = b.net < 0 ? -1 : 1;
  const what = (l: BalanceLine) => [lineTitle(l, b, false), forText(l, false)].filter(Boolean).join(" ");
  const lines = [...b.open].reverse().map((l) => `${formatDate(l.date)}  ${what(l)}  ${money(l.cents * sign)}`);
  return [head, ...(lines.length ? ["", ...lines] : [])].join("\n");
}
