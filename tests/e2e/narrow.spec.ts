import type { BrowserContext, Page } from "playwright/test";
import { expect, joinAs, sql, test } from "./helpers";

/** The narrowest phones in use: a Galaxy S, and the same one with its display set larger. */
const WIDTHS = [360, 320];
const PAGES = ["/", "/receipts", "/scan", "/review", "/budgets", "/more", "/insights", "/stores", "/bank", "/payback", "/payback/people", "/payback/statements", "/returns", "/warranties", "/taxes", "/exports", "/settings", "/settings/account", "/settings/notifications", "/settings/cards", "/settings/rules"];

let context: BrowserContext;
let page: Page;
let back: string;

/** Nell’s receipts have the longest names there are, and nobody else sees them. */
test.beforeAll(async ({ browser }) => {
  ({ context, page } = await joinAs(browser, "Nell Harrow", "nell@example.com", "203.0.113.170"));
  await sql(`insert into categories (name, slug, sort_order) values ('Restaurants, takeout and work lunches', 'e2e-long', 999)`);
  for (const [i, store] of ["La Parrilla Mexican Restaurant & Cantina", "The Original Neighborhood Hardware & Garden Center", "Ace", "Supercalifragilisticexpialidocious", "Corner Shop"].entries())
    await sql(
      `insert into receipts (status, visibility, owner_id, uploaded_by_id, merchant_name, purchase_date, total_cents, review_reasons, category_id)
       select $3, 'private', id, id, $1, current_date - $2::int, 1234567, $4, (select id from categories where slug = 'e2e-long') from "user" where email = 'nell@example.com'`,
      [store, i, i % 2 ? "filed" : "needs_review", i % 2 ? [] : ["low_confidence"]],
    );
  [{ id: back }] = (await sql<{ id: string }>(
    `insert into send_backs (store, items, send_by, take_to, return_number, tracking_number, expected_cents, added_by_id, visibility)
     select 'The Original Neighborhood Hardware & Garden Center', '[{"name": "Noise-cancelling over-ear headphones with a carrying case", "printed": "SUPERCALIFRAGILISTICEXPIALIDOCIOUS HEADPHONES", "quantity": 12}]', current_date + 3, 'The UPS Store on Ponce de Leon Avenue', 'RMA-100200300400500600700800900', '9400 1000 0000 0000 0000 00', 1234567, id, 'private' from "user" where email = 'nell@example.com' returning id`,
  )) as [{ id: string }];
  await sql(`insert into warranties (receipt_id, item_name, return_by) select id, 'Noise-cancelling over-ear headphones with a carrying case', current_date + 3 from receipts where merchant_name = 'Corner Shop'`);
});
test.afterAll(async () => {
  await sql(`delete from receipts where uploaded_by_id = (select id from "user" where email = 'nell@example.com')`);
  await sql("delete from send_backs where id = $1", [back]);
  await sql(`delete from categories where slug = 'e2e-long'`);
  await context.close();
});

for (const width of WIDTHS)
  test(`nothing is wider than a ${width}px phone, and the tab bar stays put`, async () => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 780 });
    for (const path of [...PAGES, `/returns/${back}`]) {
      await page.goto(path);
      const { wide, bar } = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth, bar: document.querySelector('nav[aria-label="Main"]')!.getBoundingClientRect().bottom }));
      expect.soft(wide, `${path} is too wide`).toBeLessThanOrEqual(width);
      // Anything too wide pushes what's fixed to the bottom off the screen.
      expect.soft(Math.round(bar), `the tab bar on ${path}`).toBe(780);
    }
  });
