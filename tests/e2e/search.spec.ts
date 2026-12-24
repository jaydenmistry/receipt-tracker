import { expect, joinAs, sql, test } from "./helpers";

test("search receipts, then clear it with one tap", async ({ page }) => {
  await page.goto("/receipts");
  const field = page.getByRole("searchbox", { name: "Search receipts" });
  const clear = page.getByRole("button", { name: "Clear the search" });
  const subtitle = page.getByText(/^\d+ receipts? · /);
  await expect(clear).toHaveCount(0);

  await field.fill("Kroger");
  await field.press("Enter");
  await expect(page).toHaveURL(/q=Kroger/);
  await expect(page.getByRole("link", { name: /^Kroger/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^Dancing Goats/ })).toHaveCount(0);
  const some = await subtitle.textContent();
  await page.waitForTimeout(300);
  await page.screenshot({ path: "data/e2e/shots/search-clear.png" });

  await clear.tap();
  await expect(field).toHaveValue("");
  await expect(page).toHaveURL(/\/receipts$/);
  await expect(subtitle).not.toHaveText(some!);
  await expect(page.getByRole("link", { name: /^Dancing Goats/ }).first()).toBeVisible();
  await expect(clear).toHaveCount(0);

  // A filter that's on stays on.
  const [c] = await sql<{ id: string }>("select id from categories where slug = 'groceries'");
  await page.goto(`/receipts?category=${c!.id}&q=Kroger`);
  await expect(field).toHaveValue("Kroger");
  await clear.tap();
  await expect(page).toHaveURL(new RegExp(`/receipts\\?category=${c!.id}$`));
});

test("filters while typing, half a word at a time", async ({ browser }) => {
  // Someone of our own: these receipts come and go.
  const { context, page } = await joinAs(browser, "Quill Vance", "quill@example.com", "203.0.113.160");
  const add = (store: string, text: string) => sql(`insert into receipts (status, visibility, owner_id, uploaded_by_id, merchant_name, purchase_date, total_cents, search_text) select 'filed', 'private', id, id, $1, current_date, 700, $1 || ' ' || $2 from "user" where email = 'quill@example.com'`, [store, text]);
  await add("Maple Grocer", "BANANAS ORG Bananas Smoked ham");
  await add("Clean Corner", "SHAMPOO 12OZ Shampoo");
  await page.goto("/receipts");
  const field = page.getByRole("searchbox", { name: "Search receipts" });
  const maple = page.getByRole("link", { name: /^Maple Grocer/ });
  const clean = page.getByRole("link", { name: /^Clean Corner/ });
  await expect(maple).toBeVisible();
  await expect(clean).toBeVisible();

  // No Enter, and the keyboard stays: they're still typing.
  await field.tap();
  await page.keyboard.type("banan", { delay: 60 });
  await expect(clean).toHaveCount(0);
  await expect(maple).toBeVisible();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("banan");
  await expect(page).toHaveURL(/q=banan$/);

  // Slow answers never take away what was typed since.
  await page.route(/receipts\?q=/, async (r) => {
    await new Promise((done) => setTimeout(done, 700));
    await r.continue();
  });
  await field.fill("");
  await page.keyboard.type("ham", { delay: 260 });
  await page.keyboard.type(" map", { delay: 260 });
  for (let i = 0; i < 12; i++) {
    expect(await field.inputValue()).toBe("ham map");
    await page.waitForTimeout(150);
  }
  await expect(maple).toBeVisible();
  await expect(clean).toHaveCount(0); // "ham" isn't the start of anything in shampoo
  await page.unroute(/receipts\?q=/);

  // Tapped before the search went out: on to the receipt, and no pulling back.
  await page.keyboard.type("l");
  await maple.tap();
  await expect(page).toHaveURL(/\/receipts\/[0-9a-f-]{36}$/);
  await page.waitForTimeout(700);
  await expect(page).toHaveURL(/\/receipts\/[0-9a-f-]{36}$/);
  await sql("delete from receipts where uploaded_by_id = (select id from \"user\" where email = 'quill@example.com')");
  await context.close();
});

test("says what a search found, and filters by whole months", async ({ browser }) => {
  const { context, page } = await joinAs(browser, "Orla Finch", "orla@example.com", "203.0.113.192");
  await sql(`with r as (insert into receipts (status, visibility, owner_id, uploaded_by_id, merchant_name, purchase_date, total_cents, search_text)
      select 'filed', 'private', id, id, 'Bolt Hardware', date_trunc('month', current_date)::date - 1, 14997, 'Bolt Hardware RYB DRL KIT Drill driver kit DRILL BITS' from "user" where email = 'orla@example.com' returning id)
    insert into line_items (receipt_id, position, description, normalized_name, quantity, total_cents) select r.id, x.p, x.d, x.n, 1, x.c from r, (values (0, 'RYB DRL KIT', 'Drill driver kit', 12900), (1, 'DRILL BITS', null, 1999), (2, 'MISC', null, 98)) x(p, d, n, c)`);
  await page.goto("/receipts?q=drill");
  const row = page.getByRole("link", { name: /^Bolt Hardware/ });
  await expect(row).toContainText("Drill driver kit$129.00+1 more");
  await page.goto("/receipts?q=bolt");
  await expect(row).toBeVisible();
  await expect(row).not.toContainText("Drill");

  await page.goto("/receipts");
  const pick = async (when: string) => {
    await page.getByRole("button", { name: /^Filter/ }).tap();
    await page.locator("dialog[open]").getByText(when, { exact: true }).tap();
    await page.locator("dialog[open]").getByRole("button", { name: "Show receipts" }).tap();
  };
  await pick("This month");
  await expect(row).toHaveCount(0);
  await pick("Last month");
  await expect(row).toBeVisible();
  const chip = page.getByRole("link", { name: "Remove filter: Last month" });
  await expect(chip).toHaveCount(1);
  await chip.tap();
  await expect(page).toHaveURL(/\/receipts$/);

  // What it is comes first, what the store prints second.
  await row.tap();
  const items = page.locator("#g-items").locator("..");
  await expect(items).toContainText(/Drill driver kit.*RYB DRL KIT.*\$129\.00/);
  await sql("delete from receipts where uploaded_by_id = (select id from \"user\" where email = 'orla@example.com')");
  await context.close();
});
