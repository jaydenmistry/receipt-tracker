export type NavDirection = "forward" | "back" | "tab" | "none";

/**
 * Which way a navigation should animate: "forward" slides the new page in from
 * the right (drilling in), "back" from the left (returning up the hierarchy),
 * "tab" cross-fades (switching sections from the tab bar or sidebar), "none"
 * when only the query string changes. A link can force one with data-nav.
 */
export function navDirection(from: string, to: string, opts: { hint?: string; fromNav?: boolean } = {}): NavDirection {
  const hint = opts.hint;
  if (hint === "forward" || hint === "back" || hint === "tab" || hint === "none") return hint;
  const a = trim(from);
  const b = trim(to);
  if (a === b) return "none";
  if (opts.fromNav) return "tab";
  if (b !== "/" && a.startsWith(`${b}/`)) return "back";
  return "forward";
}

function trim(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}
