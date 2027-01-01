import { ORIGIN } from "./env.mjs";
import { expect, sheet, sql, test, toast } from "./helpers";

test("change someone's role, disable them and undo", async ({ page }) => {
  // Someone of our own: other tests are signed in as Sam while this runs.
  await sql(`insert into "user" (id, name, email) values ('e2e-kim', 'Kim Vale', 'kim@example.com')`);
  await page.goto("/settings/household");
  const kim = page.getByRole("button", { name: /Kim Vale/ });
  await kim.tap();
  await sheet(page).locator("label", { hasText: "Viewer" }).tap();
  await expect(kim).toContainText("Viewer");
  await sheet(page).getByRole("button", { name: "Disable Kim's account" }).tap();
  await expect(kim).toContainText("Disabled");
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect(kim).toContainText("Viewer");

  // Nobody can lock themselves out.
  await page.getByRole("button", { name: /\(you\)/ }).tap();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: /Disable/ })).toHaveCount(0);
});

test("add a subcategory, archive it and undo", async ({ page }) => {
  await page.goto("/settings/categories");
  const groceries = page.locator("section[aria-label=Groceries]");
  await groceries.getByRole("button", { name: "Add a subcategory" }).tap();
  await sheet(page).getByLabel("Name").fill("Snacks");
  await sheet(page).getByRole("button", { name: "Add", exact: true }).tap();
  const snacks = groceries.getByRole("button", { name: /^Snacks/ });
  await snacks.tap();
  await sheet(page).getByRole("button", { name: "Archive Snacks" }).tap();
  await expect(snacks).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect(snacks).toBeVisible();
});

test("a sheet stays in its place when the browser brings its title into view", async ({ page }) => {
  await page.goto("/settings/categories");
  await page.getByRole("button", { name: /^Pets/ }).first().tap();
  await expect(sheet(page).getByRole("button", { name: "Archive Pets" })).toBeVisible();
  // iPhones do that just as it starts to slide in from below the screen: put back there, it mustn't move, and nor must the page.
  const moved = await sheet(page).evaluate((dialog) => {
    const at = scrollY;
    const title = dialog.querySelector("h2")!;
    const panel = dialog.lastElementChild!.firstElementChild as HTMLElement;
    panel.style.transform = "translateY(100%)";
    const below = title.getBoundingClientRect().top > innerHeight;
    title.scrollIntoView({ block: "center" });
    return { below, sheet: dialog.scrollTop, page: scrollY - at };
  });
  expect(moved).toEqual({ below: true, sheet: 0, page: 0 });
});

test("the System page says when Claude turned the server's sign-in down", async ({ page }) => {
  const put = (key: string, value: unknown) => sql("insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = $2", [key, JSON.stringify(value)]);
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  await put("aiStatus", { provider: "subscription", configured: true, apiKeyAvailable: false, model: "claude-test", at: ago(0) });
  await page.goto("/settings/system");
  await expect(page.getByText("Ready, but it hasn’t read a receipt yet.")).toBeVisible();

  // Days old and still not fixed: it stays.
  await put("aiLastError", { at: ago(3 * 24 * 60), kind: "NotAuthenticated", message: "Claude rejected the subscription token (authentication_failed)." });
  await page.reload();
  await expect(page.getByText(/Claude rejected the token on the server/)).toBeVisible();

  await put("aiLastSuccessAt", ago(1));
  await page.reload();
  await expect(page.getByText("Reading receipts.")).toBeVisible();
  await sql("delete from settings where key in ('aiStatus', 'aiLastError', 'aiLastSuccessAt')");
});

test("text size changes the whole app, on this device only", async ({ page, browser }) => {
  const size = (p = page) => p.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  await page.goto("/settings/account");
  expect(await size()).toBe(16);
  await page.locator("label", { hasText: "Larger" }).tap();
  await expect.poll(() => size()).toBeCloseTo(20.8, 1);
  // The server sends the next page at that size, so nothing jumps.
  const html = await (await page.request.get("/more")).text();
  expect(html).toContain("--text-scale:1.3");
  await page.goto("/more");
  expect(await size()).toBeCloseTo(20.8, 1);
  const other = await browser.newContext({ baseURL: ORIGIN, storageState: "data/e2e/admin.json" });
  const elsewhere = await other.newPage();
  await elsewhere.goto("/more");
  expect(await size(elsewhere)).toBe(16);
  await other.close();
});
