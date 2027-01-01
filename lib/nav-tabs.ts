/** The phone's tabs, and what is reached through each of them. */
const UNDER: Record<string, string[]> = {
  "/": [],
  // What's to check is counted on Receipts, and answered in Review.
  "/receipts": ["/review"],
  "/scan": [],
  "/payback": [],
  "/more": ["/budgets", "/returns", "/warranties", "/insights", "/stores", "/items", "/bank", "/taxes", "/exports", "/settings"],
};

const within = (path: string, root: string) => (root === "/" ? path === "/" : path === root || path.startsWith(`${root}/`));

/** The tab to light up on a page: every page has one. */
export function tabFor(path: string): string {
  return Object.entries(UNDER).find(([tab, more]) => [tab, ...more].some((root) => within(path, root)))?.[0] ?? "/more";
}

/** The sidebar's entry for a page: the page itself, or what it's under. */
export function entryFor(path: string, entries: readonly string[]): string | null {
  if (within(path, "/items")) return "/stores";
  return entries.find((x) => within(path, x)) ?? null;
}
