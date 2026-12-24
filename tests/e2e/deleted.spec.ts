import type { BrowserContext, Page } from "playwright/test";
import { expect, hold, joinAs, sheet, sql, swipe, test, toast } from "./helpers";

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  ({ context, page } = await joinAs(browser, "Tess Marlow", "tess@example.com", "203.0.113.180"));
  for (const store of ["Lantern Books", "Pinecone Cafe"])
    await sql(`insert into receipts (status, visibility, owner_id, uploaded_by_id, merchant_name, purchase_date, total_cents) select 'filed', 'private', id, id, $1, current_date, 1900 from "user" where email = 'tess@example.com'`, [store]);
});
test.afterAll(async () => {
  await sql(`delete from receipts where uploaded_by_id = (select id from "user" where email = 'tess@example.com')`);
  await context.close();
});

const row = (name: string) => page.getByRole("link", { name: new RegExp(`^${name}`) });
const gone = async (name: string) => (await sql<{ gone: boolean }>("select deleted_at is not null gone from receipts where merchant_name = $1", [name]))[0]!.gone;

test("a flick only opens the row; dragging it across deletes, and it can be brought back", async () => {
  await page.goto("/receipts");
  const box = (await row("Lantern Books").boundingBox())!;
  const y = box.y + box.height / 2;
  await swipe(page, [320, y], [170, y], 3);
  await page.waitForTimeout(600);
  expect(await gone("Lantern Books")).toBe(false);
  expect((await row("Lantern Books").boundingBox())!.x).toBeLessThan(box.x - 60); // sitting open
  await page.getByRole("heading", { level: 1 }).tap();
  await expect.poll(async () => (await row("Lantern Books").boundingBox())!.x).toBeCloseTo(box.x, 0);

  await swipe(page, [360, y], [70, y], 14);
  await expect(toast(page)).toContainText("Deleted Lantern Books");
  await expect(row("Lantern Books")).toHaveCount(0);

  // The toast is long gone.
  await page.goto("/receipts");
  await page.getByRole("link", { name: /Recently deleted/ }).tap();
  await expect(page.getByRole("heading", { name: "Recently deleted" })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "data/e2e/shots/deleted.png" });
  await page.getByRole("button", { name: "Bring back Lantern Books" }).tap();
  await expect(toast(page)).toContainText("Lantern Books is back");
  await expect(page.getByRole("button", { name: "Bring back Lantern Books" })).toHaveCount(0);
  expect(await gone("Lantern Books")).toBe(false);
});

test("holding a row opens its actions, and letting go presses none of them", async () => {
  await page.goto("/receipts");
  const middle = async (l: ReturnType<typeof row>) => {
    const b = (await l.boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  let at = await middle(row("Lantern Books"));
  await (await hold(page, at.x, at.y))();
  const share = sheet(page).getByRole("button", { name: "Share with the household" });
  await expect(share).toBeVisible();
  await page.waitForTimeout(500);
  const button = await middle(share);
  await sheet(page).getByRole("button", { name: "Close" }).tap();
  await expect(sheet(page)).toHaveCount(0);

  // A row low on the screen: its sheet comes up under the finger.
  await page.evaluate((by) => (document.querySelector("main")!.style.paddingTop = `${by}px`), button.y - at.y);
  at = await middle(row("Lantern Books"));
  const lift = await hold(page, at.x, at.y, 1100);
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest("button")?.textContent, [at.x, at.y])).toContain("Share with the household");
  await lift();
  await page.waitForTimeout(400);
  await expect(share).toBeVisible();
  expect(await sql("select 1 from receipts where merchant_name = 'Lantern Books' and visibility = 'private'")).toHaveLength(1);
  // The next tap is one again.
  await sheet(page).getByRole("button", { name: "Close" }).tap();
  await expect(sheet(page)).toHaveCount(0);
});

test("a tap right after a flick counts", async () => {
  await page.goto("/receipts");
  const b = (await row("Lantern Books").boundingBox())!;
  const y = b.y + b.height / 2;
  // The button a flicked row shows.
  await swipe(page, [330, y], [150, y], 7);
  await page.waitForTimeout(300);
  await page.getByRole("listitem").filter({ has: row("Lantern Books") }).locator("[data-swipe-action]").filter({ hasText: "Delete" }).tap();
  await expect(toast(page)).toContainText("Deleted Lantern Books");
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect(row("Lantern Books")).toBeVisible();
  // The page, once a sheet is flicked shut.
  await page.getByRole("button", { name: /^Filter/ }).tap();
  await expect(sheet(page)).toBeVisible();
  await page.waitForTimeout(500);
  const top = (await sheet(page).getByRole("heading").boundingBox())!.y;
  await swipe(page, [195, top], [195, top + 320], 7);
  await expect(sheet(page)).toHaveCount(0);
  await page.getByRole("button", { name: /^Filter/ }).tap();
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
});

test("not after a month", async () => {
  await sql("update receipts set deleted_at = now() - interval '31 days' where merchant_name = 'Pinecone Cafe'");
  await page.goto("/receipts/deleted");
  await expect(page.getByRole("button", { name: "Bring back Pinecone Cafe" })).toHaveCount(0);
});

test("no connection: the tabs stay, and the page comes by itself", async () => {
  await page.goto("/more");
  const tab = (name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name });
  await context.setOffline(true);
  await tab("Receipts").tap();
  await expect(page.getByRole("heading", { name: "No connection" })).toBeVisible();
  await expect(tab("Receipts")).toHaveAttribute("aria-current", "page");
  await tab("More").tap();
  await expect(page.getByRole("heading", { level: 1, name: "More" })).toBeVisible();
  await tab("Receipts").tap();
  await context.setOffline(false);
  await expect(row("Lantern Books")).toBeVisible();
});

test("signing out asks first", async () => {
  await page.goto("/settings/account");
  const signOut = page.getByRole("button", { name: "Sign out", exact: true });
  await signOut.tap();
  await expect(sheet(page)).toContainText("You’ll sign in again to see them here.");
  await sheet(page).getByRole("button", { name: "Stay signed in" }).tap();
  await expect(sheet(page)).toHaveCount(0);

  // Set up with a code, and no fingerprint saved.
  await sql(`delete from account where user_id = (select id from "user" where email = 'tess@example.com')`);
  await page.reload();
  await signOut.tap();
  await expect(sheet(page)).toContainText("You’d need a new code to get back in");
  await sheet(page).getByRole("button", { name: "Sign out" }).tap();
  await expect(page).toHaveURL(/\/login/);
});
