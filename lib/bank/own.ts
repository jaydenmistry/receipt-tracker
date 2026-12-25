/** Money someone moved between accounts of their own, told apart from money somebody sent them. Pure. */

export interface CameIn {
  date: string;
  cents: number;
  description: string;
  kind: string;
}

/** The last digits a bank prints for the account at the other end: "Online Transfer from SAV ...1234". */
export const otherEnd = (description: string): string | null => /(?:\.{2,}|x{2,}|\*{2,}|\bending in )\s?(\d{4})\b/i.exec(description)?.[1] ?? null;

const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * What came in from somebody else. `numbers`: the last digits of their own
 * accounts, and `outs`: what left those. Where the bank names the other
 * account, that settles it. A transfer without a number is theirs if as much
 * left one of their accounts around then, and each of those explains only one.
 */
export function fromOthers<T extends CameIn>(rows: readonly T[], outs: readonly { date: string; cents: number }[], numbers: ReadonlySet<string>): T[] {
  const left = [...outs];
  const nearest = (x: T) => {
    const at = left.reduce((best, o, i) => (o.cents === x.cents && days(o.date, x.date) <= 3 && (best < 0 || days(o.date, x.date) < days(left[best]!.date, x.date)) ? i : best), -1);
    return at < 0 ? null : left.splice(at, 1)[0]!;
  };
  const own = new Set<T>();
  for (const x of rows) {
    if (!numbers.has(otherEnd(x.description) ?? "")) continue;
    own.add(x);
    nearest(x);
  }
  for (const x of rows) if (x.kind === "transfer" && otherEnd(x.description) === null && nearest(x)) own.add(x);
  return rows.filter((x) => !own.has(x));
}
