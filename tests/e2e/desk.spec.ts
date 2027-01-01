import type { Browser } from "playwright/test";
import { ORIGIN } from "./env.mjs";
import { expect, test } from "./helpers";

/** Alex, on a computer. */
async function atDesk(browser: Browser, width = 1440) {
  const context = await browser.newContext({ baseURL: ORIGIN, storageState: "data/e2e/admin.json", viewport: { width, height: 900 }, hasTouch: false, isMobile: false });
  return { context, page: await context.newPage() };
}

test("on a computer the list stays beside the open receipt, and the keyboard is enough", async ({ browser }) => {
  const { context, page } = await atDesk(browser);
  const beside = page.getByRole("complementary", { name: "Receipts" });
  const open = beside.locator("a[aria-current]");
  await page.goto("/");
  await page.keyboard.press("/");
  await expect(page).toHaveURL(/\/receipts$/);
  await expect(page.getByRole("searchbox", { name: "Search receipts" })).toBeFocused();
  await expect(beside).toHaveCount(0);
  await page.keyboard.type("kroger");
  await expect(page).toHaveURL(/q=kroger/);
  await expect(page.getByRole("link", { name: /^Dancing Goats/ })).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");

  // The same receipts, with this one marked and ready for the arrow keys.
  await expect(beside).toBeVisible();
  await expect(open).toBeFocused();
  await expect(beside.getByRole("searchbox")).toHaveValue("kroger");
  await expect(page.getByRole("heading", { level: 1, name: "Kroger" })).toBeVisible();
  const first = new URL(page.url()).pathname;
  await page.waitForTimeout(500);
  await page.screenshot({ path: "data/e2e/shots/desk.png" });
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => new URL(page.url()).pathname).not.toBe(first);
  await expect(open).toBeFocused();
  // Searching again leaves the open receipt where it is.
  const second = page.url();
  await page.keyboard.press("/");
  await page.keyboard.type("dancing");
  await expect(beside.getByRole("link", { name: /^Dancing Goats/ }).first()).toBeVisible();
  expect(page.url()).toBe(second);
  await beside.getByRole("link", { name: /^Dancing Goats/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: /Dancing Goats/ })).toBeVisible();

  // Not while there's something unsaved.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Notes").fill("Half a sentence");
  await beside.locator("a[data-row]").nth(1).click();
  await expect(page.getByText("Save or cancel your changes first")).toBeVisible();
  await expect(page.getByLabel("Notes")).toHaveValue("Half a sentence");
  await page.getByRole("button", { name: "Cancel" }).first().click();
  await page.getByRole("button", { name: "Discard" }).click();

  // Back is the list they came from, not every receipt in between.
  await page.goBack();
  await expect(page).toHaveURL(/\/receipts\?q=kroger$/);
  await context.close();
});

test("without the room for it, a receipt opens by itself", async ({ browser }) => {
  const { context, page } = await atDesk(browser, 1280);
  await page.goto("/receipts?q=kroger");
  await page.locator("#main a[data-row]").first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Kroger" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Receipts" })).toHaveCount(0);
  await expect(page.locator("#main").getByRole("link", { name: "Receipts" }).first()).toBeVisible();
  await context.close();
});
