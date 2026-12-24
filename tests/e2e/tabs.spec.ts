import { expect, tab, test } from "./helpers";

declare global {
  interface Window {
    transitions: number;
  }
}

test("tabs switch at once; opening and leaving a receipt animates", async ({ page }) => {
  await page.addInitScript(() => {
    window.transitions = 0;
    const native = Document.prototype.startViewTransition;
    Document.prototype.startViewTransition = function (arg) {
      window.transitions++;
      return native.call(this, arg);
    };
  });
  const transitions = () => page.evaluate(() => window.transitions);
  await page.goto("/");
  for (const [name, title] of [
    ["Receipts", "Receipts"],
    ["Paying back", "Paying back"],
    ["Add a receipt", "Add receipt"],
    ["More", "More"],
    ["Home", "Home"],
    ["Receipts", "Receipts"],
  ] as const) {
    await page.evaluate(() => scrollTo(0, 300));
    await tab(page, name).tap();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  }
  expect(await transitions()).toBe(0);

  // One from the seed: the newest can belong to another test, and be deleted by it.
  await page.locator("li a[href^='/receipts/']").filter({ hasText: "Kroger" }).first().tap();
  await expect(page).toHaveURL(/\/receipts\/.+/);
  await expect.poll(transitions).toBe(1);
  await page.getByRole("link", { name: "Receipts" }).first().tap();
  await expect(page).toHaveURL(/\/receipts$/);
  await expect.poll(transitions).toBe(2);
});
