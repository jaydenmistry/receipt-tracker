import { formatDate, money } from "@/lib/format";
import type { Balance, BalanceLine, Side } from "./index";

/** Words for balances and payments. Pure and client-safe. */

export const METHODS = { zelle: "Zelle", cash: "Cash", other: "Other" } as const;

const first = (name: string) => name.split(" ")[0]!;
/** "Sam", or the whole name of people who pay together. */
export const shortName = (s: Side): string => (s.plural ? s.name : first(s.name));
const owe = (s: Side) => (s.plural ? "owe" : "owes");

/** "Sam owes you" · "You owe Sam" · "Sam owes Alex" · "Even with Sam". */
export function owesText(b: Pick<Balance, "me" | "other" | "net">, mine: boolean): string {
  const [me, other] = [shortName(b.me), shortName(b.other)];
  if (b.net === 0) return mine ? `Even with ${other}` : `${me} and ${other} are even`;
  if (b.net > 0) return `${other} ${owe(b.other)} ${mine ? "you" : me}`;
  return mine ? `You owe ${other}` : `${me} ${owe(b.me)} ${other}`;
}

/** What a line is, seen from `me`: the store, or who paid whom. */
export function lineTitle(l: BalanceLine, b: Pick<Balance, "me" | "other">, mine: boolean): string {
  if (l.kind === "receipt") return l.hidden ? "Private receipt" : (l.store ?? "Unknown store");
  const [me, other] = [shortName(b.me), shortName(b.other)];
  return l.cents < 0 ? `${other} paid ${mine ? "you" : me}` : `${mine ? "You" : me} paid ${other}`;
}

/** The balance as a message to send: names rather than "you", since someone else reads it. */
export function statementText(b: Balance, date: string): string {
  const head = b.net === 0 ? `${owesText(b, false)}.` : `${owesText(b, false)} ${money(Math.abs(b.net))} as of ${formatDate(date)}.`;
  // Amounts are what each line adds to that debt.
  const sign = b.net < 0 ? -1 : 1;
  const lines = [...b.open].reverse().map((l) => `${formatDate(l.date)}  ${lineTitle(l, b, false)}  ${money(l.cents * sign)}`);
  return [head, ...(lines.length ? ["", ...lines] : [])].join("\n");
}
