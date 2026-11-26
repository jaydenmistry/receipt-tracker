import { expect, sheet, sql, test, toast } from "./helpers";

const shot = (name: string) => ({ path: `data/e2e/shots/${name}.png`, fullPage: true });

test("from a receipt to its store, to an item's price history", async ({ page }) => {
  const [r] = await sql<{ id: string }>("select id from receipts where merchant_name = 'Kroger' order by purchase_date desc limit 1");
  await page.goto(`/receipts/${r!.id}`);
  // A line naming only a department has no history to open.
  await expect(page.getByRole("link", { name: /GROCERY/ })).toHaveCount(0);
  await page.getByRole("heading", { level: 1 }).getByRole("link", { name: "Kroger" }).tap();
  await expect(page).toHaveURL(/\/stores\//);
  await expect(page.getByRole("heading", { name: "Often bought" })).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot(shot("store"));

  await page.getByRole("link", { name: /^2% milk/ }).tap();
  await expect(page).toHaveURL(/\/items\//);
  await expect(page.getByText(/^1 gal · bought \d+ times$/)).toBeVisible();
  // One history for both stores, though they print it differently.
  await expect(page.getByRole("figure")).toContainText("Kroger");
  await expect(page.getByRole("figure")).toContainText("Trader Joe's");
  await expect(page.getByText("Lowest in the last 3 months")).toBeVisible();
  const plot = page.getByTestId("price-plot");
  await plot.tap({ position: { x: 60, y: 80 } });
  await expect(plot).toContainText(/\$\d\.\d\d/);
  await page.waitForTimeout(400);
  await page.screenshot(shot("item"));
});

test("find a store, rename it and undo", async ({ page }) => {
  await page.goto("/more");
  await page.getByRole("link", { name: "Stores" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Stores" })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot(shot("stores"));
  await page.getByPlaceholder("Search stores").fill("ponce");
  await expect(page.locator("main li, li").filter({ hasText: "visit" })).toHaveCount(1);
  await page.getByRole("link", { name: /Ponce City Tavern/ }).tap();
  await page.getByRole("button", { name: "Edit" }).tap();
  await sheet(page).getByLabel("Name").fill("Shell");
  await sheet(page).getByRole("button", { name: "Save" }).tap();
  await expect(sheet(page).getByRole("alert")).toContainText("already a store called Shell");
  await sheet(page).getByLabel("Name").fill("PCT");
  await sheet(page).getByRole("button", { name: "Save" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "PCT" })).toBeVisible();
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Ponce City Tavern" })).toBeVisible();
});

test("combine two stores, then two items, then take one back out", async ({ page }) => {
  // A misread store with its own wording for yogurt; and yogurt at Shell under another name.
  await sql(`with u as (select id from "user" where email = 'alex@example.com'),
      m as (insert into merchants (name, key) values ('Shel Gas', 'shelgas') returning id),
      p as (insert into products (name) values ('Plain yogurt'), ('Yogurt cup') returning id, name),
      w as (insert into product_wordings (merchant_id, key, product_id)
        select m.id, 'yog plain', p.id from m, p where p.name = 'Plain yogurt'
        union all select s.id, 'yogurt cup', p.id from merchants s, p where s.key = 'shell' and p.name = 'Yogurt cup'),
      r as (insert into receipts (status, owner_id, uploaded_by_id, merchant_id, merchant_name, purchase_date, total_cents)
        select 'filed', u.id, u.id, m.id, 'Shel Gas', current_date - 3, 500 from u, m
        union all select 'filed', u.id, u.id, s.id, 'Shell', current_date - 2, 550 from u, merchants s where s.key = 'shell' returning id, merchant_name)
    insert into line_items (receipt_id, position, description, total_cents, product_id)
      select r.id, 0, case when r.merchant_name = 'Shell' then 'YOGURT CUP' else 'YOG PLAIN' end, 500, p.id from r, p
      where (r.merchant_name = 'Shell') = (p.name = 'Yogurt cup')`);
  await page.goto("/stores");
  await page.getByRole("link", { name: /Shel Gas/ }).tap();
  await page.getByRole("button", { name: "Edit" }).tap();
  await sheet(page).getByRole("button", { name: "Same store as another" }).tap();
  await sheet(page).getByPlaceholder("Search stores").fill("shell");
  await sheet(page).getByRole("button", { name: /^Shell/ }).tap();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "data/e2e/shots/combine.png" });
  await sheet(page).getByRole("button", { name: "Combine" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Shell" })).toBeVisible();
  expect(await sql("select 1 from merchants where key = 'shelgas'")).toHaveLength(0);
  expect(await sql("select 1 from merchant_aliases a join merchants m on m.id = a.merchant_id where a.key = 'shelgas' and m.key = 'shell'")).toHaveLength(1);

  const [plain] = await sql<{ id: string }>("select id from products where name = 'Plain yogurt'");
  await page.goto(`/items/${plain!.id}`);
  await page.getByRole("button", { name: "Edit" }).tap();
  await sheet(page).getByRole("button", { name: "Same item as another" }).tap();
  await sheet(page).getByRole("button", { name: /^Yogurt cup/ }).tap();
  await sheet(page).getByRole("button", { name: "Combine" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Yogurt cup" })).toBeVisible();
  await expect(page.getByText("bought 2 times")).toBeVisible();

  await page.getByRole("button", { name: "Edit" }).tap();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "data/e2e/shots/item-edit.png" });
  await sheet(page).getByRole("button", { name: /Separate yog plain/i }).tap();
  await expect(page.getByText("bought once")).toBeVisible();
});

test("editing a receipt keeps each item's product and warranty", async ({ page }) => {
  const [r] = await sql<{ id: string }>("select id from receipts where merchant_name = 'Best Buy' limit 1");
  const links = () => sql("select li.id, li.product_id, w.line_item_id from line_items li left join warranties w on w.receipt_id = li.receipt_id where li.receipt_id = $1", [r!.id]);
  const before = await links();
  expect(before[0]!.product_id).toBeTruthy();
  expect(before[0]!.line_item_id).toBe(before[0]!.id);
  await page.goto(`/receipts/${r!.id}`);
  await page.getByRole("button", { name: "Edit", exact: true }).first().tap();
  await page.getByLabel("Notes").fill("gift");
  await page.getByRole("button", { name: "Done", exact: true }).first().tap();
  await expect(page.getByRole("button", { name: "Edit", exact: true }).first()).toBeVisible();
  expect(await sql("select notes from receipts where id = $1", [r!.id])).toEqual([{ notes: "gift" }]);
  expect(await links()).toEqual(before);
});

test("someone else's private receipt stays out of stores and items", async ({ page }) => {
  await sql(`with u as (select id from "user" where email = 'sam@example.com'),
      m as (insert into merchants (name, key) values ('Secret Gifts', 'secretgifts') returning id),
      p as (insert into products (name) values ('Surprise') returning id),
      r as (insert into receipts (status, visibility, owner_id, uploaded_by_id, merchant_id, merchant_name, purchase_date, total_cents)
        select 'filed', 'private', u.id, u.id, m.id, 'Secret Gifts', current_date, 5000 from u, m returning id)
    insert into line_items (receipt_id, position, description, total_cents, product_id) select r.id, 0, 'SURPRISE', 5000, p.id from r, p`);
  await page.goto("/stores");
  await expect(page.getByRole("link", { name: /Kroger/ })).toBeVisible();
  await expect(page.getByText("Secret Gifts")).toHaveCount(0);
  const [ids] = await sql<{ store: string; item: string }>("select (select id from merchants where key = 'secretgifts') store, (select id from products where name = 'Surprise') item");
  for (const path of [`/stores/${ids!.store}`, `/items/${ids!.item}`]) {
    const res = await page.request.get(path);
    expect(await res.text()).not.toContain("Surprise");
    expect(res.status()).toBe(404);
  }
});
