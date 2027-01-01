import type { Page } from "playwright/test";
import { ORIGIN } from "./env.mjs";
import { added, expect, joinAs, sheet, sql, test, toast } from "./helpers";

const shot = (name: string) => ({ path: `data/e2e/shots/${name}.png`, fullPage: true });
const us = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
const out = (cents: number) => (-cents / 100).toFixed(2);

/** Everything here works on one card, in order. */
test.describe.configure({ mode: "serial" });

async function pickFile(page: Page, name: string, text: string) {
  await page.locator('main input[type="file"]').first().setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(text) });
}

/** A made-up card file: two purchases with receipts, a dinner with a tip, one with no receipt, and a payment. */
async function cardFile() {
  const [kroger] = await sql<{ d: string; c: number }>("select purchase_date::text d, total_cents c from receipts where merchant_name = 'Kroger' order by purchase_date desc limit 1");
  const [power] = await sql<{ d: string; c: number }>("select purchase_date::text d, total_cents c from receipts where merchant_name = 'Georgia Power' order by purchase_date desc limit 1");
  const [tavern] = await sql<{ d: string; c: number }>("select purchase_date::text d, total_cents c from receipts where merchant_name = 'Ponce City Tavern' order by purchase_date desc limit 1");
  const tip = Math.round(tavern!.c * 0.2);
  const text = [
    "Transaction Date,Post Date,Description,Category,Type,Amount,Memo",
    `${us(kroger!.d)},${us(kroger!.d)},KROGER #420,Groceries,Sale,${out(kroger!.c)},`,
    `${us(power!.d)},${us(power!.d)},GEORGIA POWER 8005550199,Bills,Sale,${out(power!.c)},`,
    `${us(tavern!.d)},${us(tavern!.d)},TST* PONCE CITY TAVERN,Food,Sale,${out(tavern!.c + tip)},`,
    `${us(kroger!.d)},${us(kroger!.d)},SQ *CORNER CAFE 4417,Food,Sale,-7.77,`,
    `${us(kroger!.d)},${us(kroger!.d)},SQ *CORNER CAFE 4417,Food,Sale,-7.77,`,
    `${us(kroger!.d)},${us(kroger!.d)},NETFLIX.COM,Bills,Sale,-15.49,`,
    `${us(kroger!.d)},${us(kroger!.d)},Payment Thank You-Mobile,,Payment,400.00,`,
  ].join("\r\n");
  return { text, tavern: tavern!, tip };
}

test("upload a card's file and match it", async ({ page }) => {
  const { text } = await cardFile();
  await page.goto("/bank");
  await expect(page.getByRole("heading", { name: "Find charges with no receipt" })).toBeVisible();
  await pickFile(page, "Chase4417_Activity.CSV", text);
  await expect(sheet(page).getByRole("heading", { name: "7 charges" })).toBeVisible();
  await expect(sheet(page).getByLabel("Last 4 digits")).toHaveValue("4417");
  await expect(sheet(page)).toContainText("1 payment, transfer or fee set aside");
  await sheet(page).getByLabel("Name").fill("Blue Visa");
  await page.waitForTimeout(400);
  await page.screenshot({ path: "data/e2e/shots/bank-upload.png" });
  await sheet(page).getByRole("button", { name: "Add 7 charges" }).tap();
  await expect(toast(page)).toContainText("7 charges added, 2 matched, 1 to check");
  await expect(page.getByRole("link", { name: "No receipt 3" })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot(shot("bank"));
  // The phone number never reached the database.
  expect(await sql("select 1 from bank_charges where description like '%8005550199%'")).toHaveLength(0);
});

test("the same file again adds nothing", async ({ page }) => {
  const { text } = await cardFile();
  await page.goto("/bank");
  await pickFile(page, "Chase4417_Activity.CSV", text);
  await expect(sheet(page).getByLabel("Card")).toHaveValue(/-/);
  await expect(sheet(page)).toContainText("7 already here");
  await expect(sheet(page).getByRole("button", { name: "Already added" })).toBeDisabled();
});

test("a tip is confirmed, and taken off again when undone", async ({ page }) => {
  const [before] = await sql<{ id: string; total_cents: number }>("select r.id, r.total_cents from charge_matches m join receipts r on r.id = m.receipt_id where m.state = 'suggested'");
  const total = async () => (await sql<{ total_cents: number; tip_cents: number | null }>("select total_cents, tip_cents from receipts where id = $1", [before!.id]))[0]!;
  await page.goto("/bank?view=check");
  await expect(page.getByText(/more than the receipt\. A tip\?/)).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot(shot("bank-check"));
  await page.getByRole("button", { name: "Yes" }).tap();
  await expect(toast(page)).toContainText("Matched");
  expect((await total()).total_cents).toBe(before!.total_cents + (await total()).tip_cents!);
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect.poll(async () => (await total()).total_cents).toBe(before!.total_cents);
  expect((await total()).tip_cents).toBeNull();
  // Back to a question, and "No" is remembered.
  await page.getByRole("button", { name: "No", exact: true }).tap();
  await expect(page.getByText("Nothing to check.")).toBeVisible();
});

test("a charge with no receipt: create one, ignore one, ignore a store for good", async ({ page }) => {
  await page.goto("/bank");
  await page.getByRole("button", { name: /Corner Cafe/ }).first().tap();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "data/e2e/shots/bank-charge.png" });
  await sheet(page).getByRole("button", { name: "Create receipt without a photo" }).tap();
  await expect(sheet(page).getByLabel("Store")).toHaveValue("Corner Cafe");
  await sheet(page).getByLabel("Category").selectOption({ label: "Groceries" });
  await page.waitForTimeout(300);
  await page.screenshot({ path: "data/e2e/shots/bank-create.png" });
  await sheet(page).getByRole("button", { name: "Save" }).tap();
  await expect(toast(page)).toContainText("Added Corner Cafe");
  const made = await sql<{ id: string; status: string }>("select id, status from receipts where merchant_name = 'Corner Cafe' and total_cents = 777");
  expect(made).toHaveLength(1);
  // The bank's name for it is remembered.
  expect(await sql("select m.name from bank_wordings w join merchants m on m.id = w.merchant_id where w.key = 'cornercafe'")).toEqual([{ name: "Corner Cafe" }]);

  // Its twin is still there, and can be ignored and brought back.
  await expect(page.getByRole("button", { name: /Corner Cafe/ })).toHaveCount(1);
  await page.getByRole("button", { name: /Corner Cafe/ }).tap();
  await sheet(page).getByRole("button", { name: "Ignore this charge" }).tap();
  await expect(page.getByRole("button", { name: /Corner Cafe/ })).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect(page.getByRole("button", { name: /Corner Cafe/ })).toHaveCount(1);

  await page.getByRole("button", { name: /Netflix/ }).tap();
  await sheet(page).getByRole("button", { name: /Always ignore Netflix/ }).tap();
  await expect(page.getByRole("button", { name: /Netflix/ })).toHaveCount(0);
  expect(await sql("select key from bank_ignores")).toEqual([{ key: "netflix" }]);

  // The receipt shows its charge, and can let go of it.
  await page.goto(`/receipts/${made[0]!.id}`);
  await expect(page.getByRole("heading", { name: "Bank charge" })).toBeVisible();
  await expect(page.getByText("Blue Visa").first()).toBeVisible();
  await page.getByRole("button", { name: "Not this one" }).tap();
  await expect(toast(page)).toContainText("Kept apart");
  // Its twin, from the same day, takes the receipt instead.
  const states = () => sql<{ state: string }>("select state from charge_matches where receipt_id = $1 order by state", [made[0]!.id]);
  await expect.poll(states).toEqual([{ state: "auto" }, { state: "refused" }]);
});

test("a photo taken for a charge belongs to it", async ({ page }) => {
  await page.goto("/bank");
  await page.getByRole("button", { name: /Corner Cafe/ }).first().tap();
  await sheet(page).getByRole("link", { name: "Add photo" }).tap();
  await expect(page.locator("main").getByText(/For the charge from/)).toContainText("Corner Cafe · $7.77");
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 420 } });
  await page.locator('input[type="file"][multiple]').first().setInputFiles({ name: "cafe.png", mimeType: "image/png", buffer: png });
  await sheet(page).getByRole("button", { name: "Save receipt" }).tap();
  await added(page);
  expect(await sql("select 1 from charge_matches m join bank_charges c on c.id = m.charge_id join receipts r on r.id = m.receipt_id where c.description like '%CORNER CAFE%' and m.state = 'confirmed' and r.status = 'processing'")).toHaveLength(1);
});

test("an order charged in two parts, and a receipt with no charge", async ({ page }) => {
  await sql(`with u as (select id from "user" where email = 'alex@example.com'), m as (insert into merchants (name, key) values ('Amazon', 'amazon') returning id)
    insert into receipts (status, owner_id, uploaded_by_id, merchant_id, merchant_name, purchase_date, total_cents, card_last4)
      select 'filed', u.id, u.id, m.id, 'Amazon', current_date - x.ago, x.c, '4417' from u, m, (values (300, 5500), (299, 1234)) x(ago, c)`);
  const [d] = await sql<{ a: string; b: string; z: string }>("select (current_date - 299)::text a, (current_date - 297)::text b, (current_date - 280)::text z");
  await page.goto("/bank");
  await pickFile(
    page,
    "Chase4417_older.CSV",
    ["Transaction Date,Post Date,Description,Category,Type,Amount,Memo", `${us(d!.a)},${us(d!.a)},AMZN Mktp US*2K4XY9ZZ1,Shopping,Sale,-30.00,`, `${us(d!.b)},${us(d!.b)},Amazon.com*RT5AB12C3,Shopping,Sale,-25.00,`, `${us(d!.z)},${us(d!.z)},LATER SHOP,Shopping,Sale,-9.00,`].join("\n"),
  );
  await sheet(page).getByRole("button", { name: "Add 3 charges" }).tap();
  await expect(toast(page)).toContainText("2 to check");
  await page.getByRole("link", { name: "Check 2" }).tap();
  await expect(page.getByText("Charged in parts?")).toHaveCount(2);
  // One yes answers for both.
  await page.getByRole("button", { name: "Yes" }).first().tap();
  await expect(page.getByText("Nothing to check.")).toBeVisible();
  await page.getByRole("link", { name: /^Matched/ }).tap();
  await expect(page.getByText(/Part of \$55\.00/)).toHaveCount(2);

  await page.goto("/bank");
  await page.getByRole("link", { name: /Receipts with no charge/ }).tap();
  await expect(page.getByRole("link", { name: /Amazon.*Blue Visa.*\$12\.34/ })).toBeVisible();
  await expect(page.getByText("$55.00")).toHaveCount(0);
});

test("the rest of an order, charged later, finds its receipt", async ({ page }) => {
  await sql(`with u as (select id from "user" where email = 'alex@example.com'), m as (insert into merchants (name, key) values ('Wayfair', 'wayfair') returning id)
    insert into receipts (status, owner_id, uploaded_by_id, merchant_id, merchant_name, purchase_date, total_cents, card_last4) select 'filed', u.id, u.id, m.id, 'Wayfair', current_date - 200, 8000, '4417' from u, m`);
  const [d] = await sql<{ a: string; b: string }>("select (current_date - 200)::text a, (current_date - 190)::text b");
  const file = (day: string, amount: string) => ["Transaction Date,Post Date,Description,Category,Type,Amount,Memo", `${us(day)},${us(day)},WAYFAIR,Home,Sale,${amount},`].join("\n");
  await page.goto("/bank");
  await pickFile(page, "Chase4417_first.CSV", file(d!.a, "-50.00"));
  await sheet(page).getByRole("button", { name: "Add 1 charge" }).tap();
  await expect(toast(page)).toContainText("1 charge added");
  await page.getByRole("button", { name: /Wayfair.*\$50\.00/ }).tap();
  await sheet(page).getByRole("button", { name: "It’s one I already have" }).tap();
  await sheet(page).getByRole("button", { name: /Wayfair.*\$80\.00/ }).tap();
  await expect(toast(page)).toContainText("Matched to Wayfair");
  await pickFile(page, "Chase4417_second.CSV", file(d!.b, "-30.00"));
  await sheet(page).getByRole("button", { name: "Add 1 charge" }).tap();
  await expect(toast(page)).toContainText("1 to check");
});

test("asks which column is which, once", async ({ page }) => {
  const text = "When,What,How much\n01/05/2026,HARDWARE HUT,12.00\n01/06/2026,BOOK NOOK,8.50\n";
  await page.goto("/bank");
  await pickFile(page, "export.csv", text);
  await expect(sheet(page).getByRole("heading", { name: "Which column is which?" })).toBeVisible();
  await sheet(page).getByLabel("Date").selectOption("0");
  await sheet(page).getByLabel("Description").selectOption("1");
  await sheet(page).getByLabel("Amount").selectOption("2");
  await page.waitForTimeout(300);
  await page.screenshot({ path: "data/e2e/shots/bank-columns.png" });
  await sheet(page).getByRole("button", { name: "Continue" }).tap();
  await sheet(page).getByLabel("Card").selectOption("new-checking");
  await sheet(page).getByLabel("Name").fill("Mine");
  await sheet(page).getByRole("button", { name: "Add 2 charges" }).tap();
  await expect(toast(page)).toContainText("2 charges added");
  await pickFile(page, "export2.csv", text);
  await expect(sheet(page).getByRole("heading", { name: "2 charges" })).toBeVisible();
});

test("private accounts and private receipts stay private", async ({ browser, page }) => {
  await sql(`with u as (select id from "user" where email = 'sam@example.com'),
      acc as (insert into bank_accounts (kind, name, visibility, added_by_id) select 'checking', 'Sams secret', 'private', id from u returning id),
      card as (select id from bank_accounts where name = 'Blue Visa'),
      i as (insert into bank_imports (account_id, from_date, to_date, added) select id, current_date, current_date, 1 from acc union all select id, current_date, current_date, 1 from card returning id, account_id),
      ch as (insert into bank_charges (account_id, import_id, date, description, key, amount_cents, kind, fingerprint)
        select i.account_id, i.id, current_date, case when i.account_id = (select id from acc) then 'HIDDEN SHOP' else 'GIFT SHOP' end, 'x', 4321, 'purchase', 'e2e' from i returning id, account_id),
      r as (insert into receipts (status, visibility, owner_id, uploaded_by_id, merchant_name, purchase_date, total_cents) select 'filed', 'private', id, id, 'Surprise Party', current_date, 4321 from u returning id)
    insert into charge_matches (charge_id, receipt_id, state) select ch.id, r.id, 'confirmed' from ch, r where ch.account_id = (select id from card)`);
  await page.goto("/bank?view=matched");
  await expect(page.getByText("Matched to a private receipt")).toBeVisible();
  await expect(page.getByText("Surprise Party")).toHaveCount(0);
  const [hidden] = await sql<{ id: string }>("select id from bank_charges where description = 'HIDDEN SHOP'");
  for (const path of ["/bank", "/bank?view=matched", "/settings/cards", `/scan?charge=${hidden!.id}`]) {
    const html = await (await page.request.get(path)).text();
    expect(html).not.toContain("HIDDEN SHOP");
    expect(html).not.toContain("Sams secret");
    expect(html).not.toContain("Surprise Party");
  }

  // The other way round: Sam sees the card, but not Alex's checking account.
  const context = await browser.newContext({ baseURL: ORIGIN, storageState: { cookies: [], origins: [] } });
  const sam = await context.newPage();
  await sam.goto("/login");
  await sam.getByLabel("Email").fill("sam@example.com");
  await sam.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await sam.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(sam.getByRole("navigation", { name: "Main" })).toBeVisible();
  await sam.goto("/bank?view=matched");
  await expect(sam.getByText("Surprise Party")).toBeVisible();
  expect(await (await sam.request.get("/settings/cards")).text()).not.toContain("Mine</span>");
  await context.close();
});

test("cards: name a number seen on receipts, and remove a card", async ({ page }) => {
  await sql("update receipts set card_last4 = '9090', card_brand = 'Mastercard' where id = (select id from receipts where merchant_name = 'Target' limit 1)");
  await page.goto("/settings/cards");
  await page.waitForTimeout(300);
  await page.screenshot(shot("cards"));
  await page.getByRole("button", { name: /9090/ }).tap();
  await expect(sheet(page).getByText("Another number for a card you have?")).toBeVisible();
  await sheet(page).getByRole("button", { name: /Blue Visa/ }).tap();
  await expect(toast(page)).toContainText("Added to Blue Visa");
  await expect(page.getByRole("button", { name: /9090/ })).toHaveCount(0);
  await page.getByRole("button", { name: /Blue Visa/ }).tap();
  await expect(sheet(page).getByRole("button", { name: "Remove 9090" })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "data/e2e/shots/card-edit.png" });
  await sheet(page).getByRole("button", { name: "Remove card" }).tap();
  await sheet(page).getByRole("alertdialog").getByRole("button", { name: "Remove" }).tap();
  await expect(page.getByRole("button", { name: /Blue Visa/ })).toHaveCount(0);
  expect(await sql("select 1 from bank_accounts where name = 'Blue Visa'")).toHaveLength(0);
});

test("a receipt made from a charge starts out for everyone the card's holder pays together with", async ({ browser }) => {
  // Arne has no account, and pays together with Tove.
  const { context, page } = await joinAs(browser, "Tove Lind", "tove@example.com", "203.0.113.198");
  await sql(`with g as (insert into settle_groups (name) values ('The Linds') returning id),
    u as (update "user" set settle_group_id = g.id from g where email = 'tove@example.com' returning "user".id),
    x as (insert into contacts (name, household, added_by_id, settle_group_id) select 'Arne Lind', true, u.id, g.id from u, g),
    a as (insert into bank_accounts (kind, name, last4s, holder_id, added_by_id, visibility) select 'card', 'Tove Visa', '{5511}', id, id, 'household' from u returning id),
    i as (insert into bank_imports (account_id, from_date, to_date, added) select id, current_date - 3, current_date - 3, 1 from a returning id, account_id)
    insert into bank_charges (account_id, import_id, date, description, key, amount_cents, kind, fingerprint) select account_id, id, current_date - 3, 'LICHEN BAKERY', 'lichenbakery', 1850, 'purchase', 'tove-bakery' from i`);
  await page.goto("/bank");
  await page.getByRole("button", { name: /Lichen Bakery/i }).tap();
  await sheet(page).getByRole("button", { name: "Create receipt without a photo" }).tap();
  const who = sheet(page).getByLabel("For");
  await expect(who.locator("option:checked")).toHaveText("The Linds");
  // A present isn't for both.
  await sheet(page).getByRole("switch", { name: "Private" }).tap();
  await expect(who.locator("option:checked")).toHaveText("Me");
  await sheet(page).getByRole("switch", { name: "Private" }).tap();
  await who.selectOption({ label: "Sam Rivera" });
  await expect(sheet(page)).toContainText("Sam Rivera will owe you $18.50. It’s your card.");
  await who.selectOption({ label: "Everyone" });
  await expect(sheet(page)).toContainText("The others will owe you their share.");
  await who.selectOption({ label: "The Linds" });
  await sheet(page).getByLabel("Category").selectOption({ index: 1 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: "data/e2e/shots/charge-together.png" });
  await sheet(page).getByRole("button", { name: "Save" }).tap();
  await expect(toast(page)).toContainText("Added Lichen Bakery");
  const [r] = await sql<{ id: string; mode: string; payer: string; owner: string; n: number }>(`select r.id, r.split_mode mode, p.email payer, o.email owner, (select count(*)::int from receipt_shares s where s.receipt_id = r.id) n
    from receipts r join "user" p on p.id = r.paid_by_id join "user" o on o.id = r.owner_id where r.uploaded_by_id = (select id from "user" where email = 'tove@example.com')`);
  expect(r).toMatchObject({ mode: "even", payer: "tove@example.com", owner: "tove@example.com", n: 2 });
  await page.goto("/payback");
  await expect(page.getByRole("heading", { level: 1, name: "Paying back" })).toBeVisible();
  await expect(page.getByRole("region", { name: "You", exact: true })).toHaveCount(0); // others in the household may owe each other
  await sql("delete from receipts where id = $1", [r!.id]);
  await sql("delete from bank_accounts where name = 'Tove Visa'");
  await sql("delete from contacts where name = 'Arne Lind'");
  await sql("delete from settle_groups where name = 'The Linds'");
  await context.close();
});
