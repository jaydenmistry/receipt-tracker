import sharp from "sharp";
import { expect, tab, test } from "./helpers";

declare global {
  interface Window {
    transitions: number;
    /** Lets a page transition that was stopped just before its end run on. */
    letGo?: () => void;
    over?: boolean;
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

test("a new page covers the one before, even if that one stands still", async ({ page }) => {
  // iPhones sometimes don't play the old page's part of a transition: it's there in full until the end.
  await page.addInitScript(() => {
    const native = Document.prototype.startViewTransition;
    Document.prototype.startViewTransition = function (arg) {
      const t = native.call(this, arg);
      void t.ready.then(() => {
        const parts = document.getAnimations().flatMap((a) => {
          const e = a.effect as KeyframeEffect | null;
          if (!e?.pseudoElement?.startsWith("::view-transition") || !e.getTiming().duration) return [];
          return [{ a, old: e.pseudoElement.startsWith("::view-transition-old(_") }];
        });
        for (const { a, old } of parts) {
          a.pause();
          a.currentTime = old ? 0 : 319;
        }
        window.letGo = () => parts.forEach(({ a }) => a.play());
      });
      void t.finished.then(() => (window.over = true));
      return t;
    };
  });
  // From a longer page to a shorter one, which has to cover all of it.
  await page.goto("/settings");
  await page.getByRole("link", { name: "Filing rules" }).tap();
  await page.waitForFunction(() => window.letGo);
  const before = await page.screenshot();
  await page.evaluate(() => window.letGo!());
  await page.waitForFunction(() => window.over);
  const [a, b] = await Promise.all([before, await page.screenshot()].map((png) => sharp(png).removeAlpha().raw().toBuffer()));
  let jumped = 0;
  for (let i = 0; i < a!.length; i += 3) if (Math.abs(a![i]! - b![i]!) + Math.abs(a![i + 1]! - b![i + 1]!) + Math.abs(a![i + 2]! - b![i + 2]!) > 24) jumped++;
  expect(jumped / (a!.length / 3)).toBeLessThan(0.002);
});
