import type { BrowserContext, CDPSession, Page } from "playwright/test";
import { expect, joinAs, sheet, sql, test, toast } from "./helpers";

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let page: Page;
let cdp: CDPSession;

/** Pilar's own private receipts, so nothing comes or goes in other tests' lists. */
test.beforeAll(async ({ browser }) => {
  ({ context, page } = await joinAs(browser, "Pilar Quint", "pilar@example.com", "203.0.113.150"));
  cdp = await context.newCDPSession(page);
});
test.afterAll(async () => {
  await sql(`delete from receipts where uploaded_by_id = (select id from "user" where email = 'pilar@example.com')`);
  await context.close();
});

const add = (store: string) => sql(`insert into receipts (status, visibility, owner_id, uploaded_by_id, merchant_name, purchase_date, total_cents) select 'filed', 'private', id, id, $1, current_date, 500 from "user" where email = 'pilar@example.com'`, [store]);
const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
/** Down by `by`, still holding on. */
async function pull(by: number, from = 260) {
  await touch("touchStart", 200, from);
  for (let i = 1; i <= 14; i++) {
    await touch("touchMove", 200, from + (by * i) / 14);
    await page.waitForTimeout(12);
  }
}
const shot = (name: string) => page.screenshot({ path: `data/e2e/shots/${name}.png`, clip: { x: 0, y: 0, width: 390, height: 300 } });
const top = () => page.getByRole("heading", { level: 1 }).evaluate((h) => h.getBoundingClientRect().top);

test("pulling a list down fetches it afresh", async () => {
  await add("Dawn Bakery");
  await page.goto("/receipts");
  await expect(page.getByRole("link", { name: /Dawn Bakery/ })).toBeVisible();
  await page.waitForLoadState("networkidle"); // up and running, not just drawn
  await add("Fresh Flowers");
  const rest = await top();

  // A little, and let go: nothing happens.
  await pull(50);
  await expect.poll(top).toBeGreaterThan(rest + 20);
  await shot("pull-1-little");
  await touch("touchEnd");
  await expect.poll(top).toBe(rest);
  await expect(page.getByRole("link", { name: /Fresh Flowers/ })).toHaveCount(0);

  // Far enough, pushed back up: also nothing.
  await pull(170);
  await shot("pull-2-armed");
  for (const y of [380, 330, 280]) await touch("touchMove", 200, y);
  await touch("touchEnd");
  await expect.poll(top).toBe(rest);
  await expect(page.getByRole("link", { name: /Fresh Flowers/ })).toHaveCount(0);

  await pull(170);
  await touch("touchEnd");
  await page.waitForTimeout(420);
  await shot("pull-3-printing");
  await expect(page.getByText("Up to date")).toBeAttached();
  await page.waitForTimeout(330);
  await shot("pull-4-done");
  await expect(page.getByRole("link", { name: /Fresh Flowers/ })).toBeVisible();
  await expect.poll(top).toBe(rest);
});

test("only from the top, and only where there's something to fetch", async () => {
  await page.goto("/insights");
  await page.evaluate(() => (document.body.style.minHeight = "3000px"));
  await page.evaluate(() => scrollTo(0, 400));
  const before = await page.evaluate(() => scrollY);
  await pull(120);
  await touch("touchEnd");
  // It scrolled, as usual.
  await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(before);

  await page.goto("/scan");
  const rest = await top();
  await pull(170);
  expect(await top()).toBe(rest);
  await touch("touchEnd");
});

test("an open page moves to a new version by itself, but not in the middle of something", async () => {
  await page.goto("/receipts");
  await page.route("**/api/version", (r) => r.fulfill({ json: { version: "a-later-one" } }));
  const mark = () => page.evaluate(() => void ((window as { old?: boolean }).old = true));
  const isOld = () => page.evaluate(() => Boolean((window as { old?: boolean }).old));
  const comeBack = () => page.evaluate(() => void document.dispatchEvent(new Event("visibilitychange")));

  await mark();
  await page.getByRole("button", { name: "Filter" }).tap();
  await expect(sheet(page)).toBeVisible();
  await comeBack();
  await page.waitForTimeout(1200);
  expect(await isOld()).toBe(true);

  await sheet(page).getByRole("button", { name: "Close" }).tap();
  await expect(sheet(page)).toHaveCount(0);
  await comeBack();
  await expect(toast(page)).toContainText("Updated to the latest version");
  expect(await isOld()).toBe(false);

  // Still not that version, whatever the reason: it doesn't go round in circles.
  await mark();
  await page.waitForTimeout(300);
  await comeBack();
  await page.waitForTimeout(1200);
  expect(await isOld()).toBe(true);
  await page.unroute("**/api/version");
  const { version } = (await (await context.request.get("/api/version")).json()) as { version: string };
  expect(version).toMatch(/^[0-9a-z]{6,}$/);
});
