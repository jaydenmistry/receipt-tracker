import type { Browser, Page } from "playwright/test";
import sharp from "sharp";
import { ORIGIN } from "./env.mjs";
import { added, expect, joinAs, sheet, sql, swipe, test, toast } from "./helpers";

const shot = async (page: Page, name: string, fullPage = true) => {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `data/e2e/shots/${name}.png`, fullPage });
};
const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ mode: "serial" });

const ids: Record<string, string> = {};

/** Made-up receipts of our own, long ago enough not to touch the numbers other tests look at. */
async function receipt(email: string, store: string, cents: number, items: [string, number][] = [], visibility = "household") {
  const [r] = await sql<{ id: string }>(
    `insert into receipts (status, visibility, owner_id, uploaded_by_id, merchant_name, purchase_date, total_cents)
     select 'filed', $4, id, id, $2, current_date - 45, $3 from "user" where email = $1 returning id`,
    [email, store, cents, visibility],
  );
  for (const [i, [description, c]] of items.entries()) await sql("insert into line_items (receipt_id, position, description, total_cents) values ($1, $2, $3, $4)", [r!.id, i, description, c]);
  ids[store] = r!.id;
}

async function asSam(browser: Browser) {
  const context = await browser.newContext({ baseURL: ORIGIN, storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill("sam@example.com");
  await page.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await page.getByRole("button", { name: "Sign in", exact: true }).tap();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  return page;
}

const openSplit = (page: Page) => page.getByRole("button", { name: /^For/ }).tap();
const chip = (page: Page, name: string) => sheet(page).getByRole("group", { name: "For", exact: true }).getByRole("button", { name: new RegExp(`${name}$`) });
const save = async (page: Page) => {
  await sheet(page).getByRole("button", { name: "Save" }).tap();
  await expect(sheet(page)).toHaveCount(0);
};

test.beforeAll(async () => {
  await receipt("alex@example.com", "Split Hardware", 4200);
  await receipt("alex@example.com", "Split Dinner", 3000);
  await receipt("alex@example.com", "Split Grocer", 2200, [
    ["Coffee beans", 1200],
    ["Dog food", 600],
    ["Bread", 200],
  ]);
  await receipt("sam@example.com", "Sam Concert", 5000);
  await receipt("alex@example.com", "Quiet Gift", 1500, [], "private");
});

test("bought for someone else: they owe all of it", async ({ page }) => {
  await page.goto(`/receipts/${ids["Split Hardware"]}`);
  await openSplit(page);
  await expect(sheet(page).getByLabel("Paid by")).toHaveValue(/^u:/);
  await chip(page, "Sam").tap();
  await expect(chip(page, "Me")).toHaveAttribute("aria-pressed", "false"); // one tap, one person
  await expect(sheet(page)).toContainText("Sam owes you $42.00");
  await shot(page, "split-one", false);
  await save(page);
  await expect(page.getByRole("button", { name: /^For/ })).toContainText("Sam Rivera");
  await page.goto("/payback");
  await expect(page.getByRole("link", { name: /Sam owes you/ })).toContainText("$42.00");
});

test("by amount, with a friend added on the spot", async ({ page }) => {
  await page.goto(`/receipts/${ids["Split Dinner"]}`);
  await openSplit(page);
  await sheet(page).getByRole("button", { name: "Split it" }).tap();
  await sheet(page).getByRole("button", { name: "Someone else" }).tap();
  await sheet(page).getByLabel("Name").fill("Jo Park");
  await sheet(page).getByRole("button", { name: "Add", exact: true }).tap();
  await expect(chip(page, "Jo")).toHaveAttribute("aria-pressed", "true");
  await sheet(page).getByRole("radio", { name: "Amounts" }).tap();
  await expect(sheet(page).getByRole("button", { name: "Save" })).toBeDisabled();
  await sheet(page).getByLabel("Jo", { exact: true }).fill("40");
  await expect(sheet(page)).toContainText("$10.00 too much");
  await sheet(page).getByLabel("Jo", { exact: true }).fill("10");
  await expect(sheet(page)).toContainText("Jo owes you $10.00");
  await shot(page, "split-amounts", false);
  await save(page);
  await expect(page.getByRole("button", { name: /^For/ })).toContainText("$20.00");
  await shot(page, "split-receipt");
});

test("by item: tax follows the items", async ({ page }) => {
  await page.goto(`/receipts/${ids["Split Grocer"]}`);
  await openSplit(page);
  await sheet(page).getByRole("button", { name: "Split it" }).tap();
  await chip(page, "Sam").tap();
  await sheet(page).getByRole("radio", { name: "Items" }).tap();
  await expect(sheet(page).getByRole("button", { name: "Save" })).toBeDisabled();
  await sheet(page).getByRole("group", { name: "Coffee beans is for" }).getByRole("button", { name: "Sam" }).tap();
  // Swiped down by accident, it asks and keeps what's been done.
  await swipe(page, [195, (await sheet(page).getByRole("heading", { name: "Who’s it for?" }).boundingBox())!.y], [195, 800], 8);
  await expect(sheet(page).getByText("This isn’t saved yet")).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, "split-unsaved", false);
  await expect(sheet(page).getByRole("group", { name: "Coffee beans is for" }).getByRole("button", { name: "Sam" })).toHaveAttribute("aria-pressed", "true");
  await sheet(page).getByText("Give the other 2 to").locator("..").getByRole("button", { name: "Me" }).tap();
  await expect(sheet(page).getByText("This isn’t saved yet")).toHaveCount(0);
  // $12 of $20 in items, so 60% of the $22 total.
  await expect(sheet(page)).toContainText("Sam owes you $13.20");
  await shot(page, "split-items", false);
  await save(page);
});

test("settle up, take it back, settle again", async ({ page }) => {
  await page.goto("/payback");
  await shot(page, "payback");
  await page.getByRole("link", { name: /Sam owes you/ }).tap();
  await expect(page.getByRole("heading", { name: "Sam", exact: true })).toBeVisible();
  await expect(page.locator("main, body").first()).toContainText("$55.20");
  await shot(page, "payback-one");
  await page.getByRole("button", { name: "Settle up" }).tap();
  await expect(sheet(page).getByLabel("Amount")).toHaveValue("55.20");
  await shot(page, "settle", false);
  await sheet(page).getByLabel("Amount").fill("20");
  await sheet(page).getByRole("button", { name: "Save" }).tap();
  await expect(toast(page)).toContainText("Sam paid you $20.00");
  await expect(page.getByText("$35.20")).toBeVisible();
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect(page.getByText("$55.20")).toBeVisible();
  await page.getByRole("button", { name: "Settle up" }).tap();
  await sheet(page).getByRole("button", { name: "Save" }).tap();
  await expect(page.getByText("Even with Sam")).toBeVisible();
  await page.locator("summary").tap();
  await expect(page.getByRole("link", { name: /Split Hardware/ })).toBeVisible();
  // Removing it and putting it back leaves everything as it was, order included.
  const payment = () => sql("select cents, created_at from settlements");
  const before = await payment();
  expect(before).toMatchObject([{ cents: 5520 }]);
  await page.getByRole("button", { name: "Remove this payment" }).tap();
  await expect(toast(page)).toHaveText(/^Payment removed/); // and the message before it has faded out
  await expect(page.getByText("Sam owes you")).toBeVisible();
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect(page.getByText("Even with Sam")).toBeVisible();
  expect(await payment()).toEqual(before);
  const pdf = await page.request.get(new URL(page.url()).pathname.replace("/payback", "/api/payback"));
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
});

test("what a friend owes, and a private receipt, stay with whoever they're for", async ({ page, browser }) => {
  const [jo] = await sql<{ id: string }>("select id from contacts where name = 'Jo Park'");
  const sam = await asSam(browser);
  await sam.goto("/payback");
  await expect(sam.getByText("Even with Alex")).toBeVisible();
  await expect(sam.locator("body")).not.toContainText("Jo");
  expect((await sam.request.get(`/payback/c-${jo!.id}`)).status()).toBe(404);
  expect((await sam.request.get(`/api/payback/c-${jo!.id}`)).status()).toBe(404);
  expect((await sam.request.get(`/receipts/${ids["Quiet Gift"]}`)).status()).toBe(404);
  // The dinner's receipt is there for everyone, but not that a friend was in on it.
  const dinner = await sam.request.get(`/receipts/${ids["Split Dinner"]}`);
  expect(dinner.status()).toBe(200);
  expect(await dinner.text()).not.toContain("Jo Park");
  // Splitting it with Sam says what that means, then lets them see it.
  await page.goto(`/receipts/${ids["Quiet Gift"]}`);
  await openSplit(page);
  await sheet(page).getByRole("button", { name: "Split it" }).tap();
  await chip(page, "Sam").tap();
  await expect(sheet(page)).toContainText("This receipt is private. Sam will be able to see it.");
  await save(page);
  expect((await sam.request.get(`/receipts/${ids["Quiet Gift"]}`)).status()).toBe(200);
  await sam.context().close();
});

test("a Zelle payment from a friend is asked about, never assumed", async ({ page, browser }) => {
  // Sam's own private checking account, and what a friend owes Sam.
  await sql(`with u as (select id from "user" where email = 'sam@example.com'),
    c as (insert into contacts (name, added_by_id) select 'Dana Field', id from u returning id),
    r as (update receipts set paid_by_id = u.id, split_mode = 'even', split_at = now() from u where receipts.id = '${ids["Sam Concert"]}' returning receipts.id),
    s as (insert into receipt_shares (receipt_id, user_id, contact_id, position) select r.id, u.id, null, 0 from r, u union all select r.id, null, c.id, 1 from r, c),
    a as (insert into bank_accounts (kind, name, visibility, added_by_id, holder_id) select 'checking', 'Sam Checking', 'private', id, id from u returning id),
    i as (insert into bank_imports (account_id, from_date, to_date, added) select id, current_date - 40, current_date - 40, 1 from a returning id, account_id)
    insert into bank_charges (account_id, import_id, date, description, key, amount_cents, kind, fingerprint) select account_id, id, '${day(40)}', 'Zelle payment from DANA FIELD', 'zelle dana field', -2500, 'income', 'e2e-zelle' from i`);
  await page.goto("/payback");
  await expect(page.locator("body")).not.toContainText("Dana");
  const sam = await asSam(browser);
  await sam.goto("/payback");
  const ask = sam.getByRole("region", { name: "Payment from Dana?" });
  await expect(ask).toContainText("That settles everything.");
  await expect(sam.getByRole("link", { name: /Dana owes you/ })).toContainText("$25.00");
  await shot(sam, "payback-question");
  await ask.getByRole("button", { name: "Yes" }).tap();
  await expect(toast(sam)).toContainText("Dana paid you $25.00");
  await expect(sam.getByText("Even with Dana")).toBeVisible();
  await expect(ask).toHaveCount(0);
  await toast(sam).getByRole("button", { name: "Undo" }).tap();
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "No" }).tap();
  await expect(ask).toHaveCount(0);
  await expect(sam.getByRole("link", { name: /Dana owes you/ })).toBeVisible();
  await sam.context().close();
});

test("someone without an account gets one, and pays together with someone", async ({ page }) => {
  await page.goto("/payback/people");
  await page.getByRole("button", { name: "Add people who pay together" }).tap();
  await sheet(page).getByLabel("Name").fill("The Two");
  await sheet(page).getByRole("button", { name: "Alex Admin" }).tap();
  await sheet(page).getByRole("button", { name: "Sam Rivera" }).tap();
  await sheet(page).getByRole("button", { name: "Save" }).tap();
  await expect(page.getByRole("button", { name: /The Two/ })).toContainText("Alex Admin, Sam Rivera");
  await shot(page, "payback-people");
  await page.goto("/payback");
  await expect(page.getByRole("link", { name: /Sam/ })).toHaveCount(0);
  await page.goto("/payback/people");
  await page.getByRole("button", { name: /The Two/ }).tap();
  await sheet(page).getByRole("button", { name: "Stop paying together" }).tap();
  await expect(page.getByRole("button", { name: /The Two/ })).toHaveCount(0);

  await page.getByRole("button", { name: /Jo Park/ }).tap();
  await sheet(page).getByRole("button", { name: "They have an account now" }).tap();
  await sheet(page).getByRole("radio", { name: /Sam/ }).tap();
  await sheet(page).getByRole("button", { name: "Move" }).tap();
  await expect(page.getByRole("button", { name: /Jo Park/ })).toHaveCount(0);
  await page.goto("/payback");
  // Jo's $10, and half of the private $15.
  await expect(page.getByRole("link", { name: /Sam owes you/ })).toContainText("$17.50");
});

test("said while adding", async ({ page }) => {
  const photo = await sharp({ create: { width: 600, height: 900, channels: 3, background: "#e8e4d8" } }).jpeg().toBuffer();
  await page.goto("/scan");
  await page.locator("input[capture]").first().setInputFiles({ name: "for-sam.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(sheet(page).getByLabel("Paid by")).toHaveCount(0);
  await sheet(page).getByRole("button", { name: "Split it" }).tap();
  await sheet(page).getByRole("button", { name: /Sam$/ }).tap();
  await expect(sheet(page).getByLabel("Paid by")).toHaveValue(/.+/);
  await sheet(page).getByLabel("Paid by").scrollIntoViewIfNeeded();
  await shot(page, "scan-split", false);
  await sheet(page).getByRole("button", { name: "Save receipt" }).tap();
  await added(page);
  const [r] = await sql<{ mode: string; n: number; payer: string }>(`select r.split_mode as mode, u.email as payer, (select count(*)::int from receipt_shares s where s.receipt_id = r.id) as n from receipts r join "user" u on u.id = r.paid_by_id where u.email = 'alex@example.com' order by r.created_at desc limit 1`);
  expect(r).toEqual({ mode: "even", n: 2, payer: "alex@example.com" });
});

test("changed while editing", async ({ page }) => {
  const [sam] = await sql<{ id: string }>(`select id from "user" where email = 'sam@example.com'`);
  await page.goto(`/receipts/${ids["Split Hardware"]}`);
  await page.getByRole("button", { name: "Edit" }).tap();
  await expect(page.getByLabel("For", { exact: true })).toHaveValue(`u:${sam!.id}`);
  await page.getByLabel("For", { exact: true }).selectOption({ label: "Me" });
  await page.getByRole("button", { name: "Done" }).first().tap();
  await expect(page.getByRole("button", { name: /^For/ })).toContainText("Me");
  // Editing something else afterwards leaves a split alone.
  await page.goto(`/receipts/${ids["Split Grocer"]}`);
  await page.getByRole("button", { name: "Edit" }).tap();
  await expect(page.getByLabel("For", { exact: true })).toHaveValue("split");
  await page.getByLabel("Notes").fill("hello");
  await page.getByRole("button", { name: "Done" }).first().tap();
  await expect(page.getByRole("button", { name: /^For/ })).toContainText("$13.20");
});

test("parents who pay together are one choice", async ({ browser }) => {
  // Two people of our own, so nobody else's balances change.
  const { context, page: kid } = await joinAs(browser, "Iris Vale", "iris@example.com", "203.0.113.191");
  await sql(`with g as (insert into settle_groups (name) values ('Folks') returning id)
    insert into contacts (name, color, household, added_by_id, settle_group_id) select x.name, '#0f766e', true, (select id from "user" where email = 'iris@example.com'), g.id from g, (values ('Otto Vale'), ('Greta Vale')) x(name)`);
  await receipt("iris@example.com", "Vale Pharmacy", 1801, [["Cough syrup", 1200], ["Tissues", 601]], "private");
  await kid.goto(`/receipts/${ids["Vale Pharmacy"]}`);
  await openSplit(kid);
  await chip(kid, "Folks").tap();
  await expect(sheet(kid)).toContainText("Folks owe you $18.01.");
  await save(kid);
  await expect(kid.getByRole("button", { name: /^For/ })).toHaveText(/Folks/);
  await kid.goto("/payback");
  await expect(kid.getByRole("link", { name: /Folks owe you/ })).toContainText("$18.01");

  // By item they're one side too.
  await kid.goto(`/receipts/${ids["Vale Pharmacy"]}`);
  await openSplit(kid);
  await expect(chip(kid, "Folks")).toHaveAttribute("aria-pressed", "true");
  await sheet(kid).getByRole("button", { name: "Split it" }).tap();
  await chip(kid, "Me").tap();
  await sheet(kid).getByRole("radio", { name: "Items" }).tap();
  await sheet(kid).getByRole("group", { name: "Cough syrup is for" }).getByRole("button", { name: "Folks" }).tap();
  await sheet(kid).getByText("Give the other 1 to").locator("..").getByRole("button", { name: "Me" }).tap();
  await expect(sheet(kid)).toContainText("Folks owe you $12.00.");
  await shot(kid, "split-together", false);
  await save(kid);
  // In the edit form as well.
  await kid.getByRole("button", { name: "Edit", exact: true }).tap();
  await kid.getByRole("combobox", { name: "For", exact: true }).selectOption({ label: "Folks" });
  await expect(kid.getByText("Folks will owe you $18.01.")).toBeVisible();
  await kid.getByRole("button", { name: "Done" }).first().tap();
  await expect(kid.getByRole("button", { name: /^For/ })).toHaveText(/Folks/);
  expect(await sql("select 1 from receipt_shares where receipt_id = $1", [ids["Vale Pharmacy"]])).toHaveLength(2);
  await sql("delete from receipts where id = $1", [ids["Vale Pharmacy"]]);
  await sql("delete from contacts where name in ('Otto Vale', 'Greta Vale')");
  await context.close();
});
