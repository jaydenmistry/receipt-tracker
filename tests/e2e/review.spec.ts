import { expect, sql, swipe, test, toast } from "./helpers";

test("file by swipe, undo, file by button, put one off", async ({ page }) => {
  await sql(`update receipts set status = 'needs_review', review_reasons = array['low_confidence']
    where id in (select id from receipts where merchant_name in ('Netflix', 'Spotify', 'Xfinity') order by purchase_date limit 3)`);
  await page.goto("/review");
  const card = page.locator("article");
  const top = () => card.getAttribute("aria-label");
  await expect(page.getByText("3 receipts to check")).toBeVisible();
  const first = await top();
  const box = (await card.boundingBox())!;
  const y = box.y + Math.min(box.height / 2, 300);

  // Too short to count.
  await swipe(page, [120, y], [165, y], 12);
  await page.waitForTimeout(500);
  expect(await top()).toBe(first);

  await swipe(page, [90, y], [290, y]);
  await expect(toast(page)).toContainText("Filed");
  await expect(page.getByText("2 receipts to check")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).tap();
  await expect(page.getByText("3 receipts to check")).toBeVisible();
  await expect.poll(top).toBe(first);

  await page.getByRole("button", { name: "Yes", exact: true }).tap();
  await expect(page.getByText("2 receipts to check")).toBeVisible();
  const second = await top();
  await page.getByRole("button", { name: "I’m not sure" }).tap();
  await expect.poll(top).not.toBe(second);
  await page.getByRole("button", { name: "I’m not sure" }).tap();
  await expect(page.getByRole("heading", { name: "That’s all for now" })).toBeVisible();
  await expect.poll(async () => (await sql<{ n: number }>("select count(*)::int n from receipts where status = 'needs_review' and merchant_name in ('Netflix', 'Spotify', 'Xfinity')"))[0]!.n).toBe(2);
  await sql("update receipts set status = 'filed', review_reasons = '{}' where status = 'needs_review' and merchant_name in ('Netflix', 'Spotify', 'Xfinity')");
});

/** One made-up receipt with something wrong with it. */
async function unclear(store: string, set: { reasons: string[]; total?: number | null; date?: string | null; copyOf?: string }) {
  const [r] = await sql<{ id: string }>(
    `insert into receipts (status, owner_id, uploaded_by_id, merchant_name, total_cents, purchase_date, review_reasons, duplicate_of_id)
     select 'needs_review', id, id, $1, $2, $3, $4, $5 from "user" where email = 'alex@example.com' returning id`,
    [store, set.total === undefined ? 1234 : set.total, set.date === undefined ? "2026-06-01" : set.date, set.reasons, set.copyOf ?? null],
  );
  return r!.id;
}
const row = async (id: string) => (await sql<{ status: string; total: number | null; date: string | null; category: string | null; reasons: string[]; gone: boolean }>("select r.status, r.total_cents total, r.purchase_date::text date, c.name category, r.review_reasons reasons, r.deleted_at is not null gone from receipts r left join categories c on c.id = r.category_id where r.id = $1", [id]))[0]!;

test("one question at a time, and Undo", async ({ page }) => {
  const id = await unclear("Blurry Bakery", { reasons: ["missing_total", "missing_date", "unknown_category"], total: null, date: null });
  // Opening the receipt asks, rather than showing the whole editor.
  await page.goto(`/receipts/${id}`);
  await expect(page).toHaveURL(/\/review\?id=/);
  await page.getByLabel("What’s the total?").fill("18.40");
  await page.waitForTimeout(400);
  await page.screenshot({ path: "data/e2e/shots/question-total.png" });
  await page.getByRole("button", { name: "Save" }).tap();
  await expect(page.getByRole("heading", { name: "When was this?" })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "data/e2e/shots/question-date.png" });
  await page.getByRole("button", { name: "Yesterday" }).tap();
  await expect(page.getByRole("heading", { name: "What was this for?" })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "data/e2e/shots/question-category.png" });
  expect(await row(id)).toMatchObject({ status: "needs_review", total: 1840, reasons: ["unknown_category"] });
  await page.getByRole("button", { name: "Something else" }).tap();
  await page.getByPlaceholder("Search categories").fill("grocer");
  await page.locator("dialog[open]").getByRole("button", { name: "Groceries" }).tap();
  await expect(toast(page)).toContainText("Filed Blurry Bakery");
  await expect.poll(async () => (await row(id)).status).toBe("filed");
  expect(await row(id)).toMatchObject({ category: "Groceries", reasons: [] });
  // The message before it may still be fading out, with an Undo of its own.
  await toast(page).locator("div").filter({ hasText: "Filed Blurry Bakery" }).getByRole("button", { name: "Undo" }).tap();
  await expect(page.getByRole("heading", { name: "What was this for?" })).toBeVisible();
  expect(await row(id)).toMatchObject({ status: "needs_review", total: 1840, category: null, reasons: ["unknown_category"] });
  // Everything is still one tap away.
  await page.getByRole("link", { name: "Edit everything" }).tap();
  await expect(page.getByLabel("Store")).toHaveValue("Blurry Bakery");
  await sql("delete from receipts where id = $1", [id]);
});

test("the same receipt twice, and not a receipt", async ({ page }) => {
  const kept = await unclear("Twin Diner", { reasons: [] });
  await sql("update receipts set status = 'filed' where id = $1", [kept]);
  const copy = await unclear("Twin Diner", { reasons: ["possible_duplicate"], copyOf: kept });
  const cat = await unclear("Cat Photo", { reasons: ["not_a_receipt", "low_confidence"] });
  await page.goto(`/review?id=${copy}`);
  await expect(page.getByRole("heading", { name: "Is this the same receipt?" })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "data/e2e/shots/question-copy.png" });
  // Both answers, not just the one that deletes, are above the tab bar.
  const tabs = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!.y;
  for (const name of ["Yes, remove the new one", "No, keep both"]) {
    const box = (await page.getByRole("button", { name }).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(tabs);
  }
  await page.getByRole("button", { name: "Yes, remove the new one" }).tap();
  await expect(toast(page)).toContainText("Removed the new one");
  expect((await row(copy)).gone).toBe(true);
  await expect(page.getByRole("heading", { name: "Is this a receipt?" })).toBeVisible();
  await page.getByRole("button", { name: "Yes", exact: true }).tap();
  await expect(page.getByRole("heading", { name: "Is the total $12.34?" })).toBeVisible();
  await page.getByRole("button", { name: "No, type it" }).tap();
  await expect(page.getByLabel("What’s the total?")).toBeFocused();
  await page.getByLabel("What’s the total?").fill("13");
  await page.getByRole("button", { name: "Save" }).tap();
  await expect(toast(page)).toContainText("Filed Cat Photo");
  await expect.poll(async () => row(cat)).toMatchObject({ status: "filed", total: 1300 });
  await sql("delete from receipts where merchant_name in ('Twin Diner', 'Cat Photo')");
});

test("shipping has a place among the amounts", async ({ page }) => {
  const [r] = await sql<{ id: string }>(`insert into receipts (status, owner_id, uploaded_by_id, merchant_name, purchase_date, subtotal_cents, tax_cents, total_cents) select 'filed', id, id, 'Needle Records', '2026-06-04', 5900, 516, 7166 from "user" where email = 'alex@example.com' returning id`);
  await sql("insert into line_items (receipt_id, position, description, total_cents) values ($1, 0, 'Vinyl LP', 5900)", [r!.id]);
  await page.goto(`/receipts/${r!.id}`);
  await page.getByRole("button", { name: "Edit" }).first().tap();
  await page.getByLabel("Shipping & fees").fill("7.50");
  await page.getByLabel("Shipping & fees").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "data/e2e/shots/fees-edit.png" });
  await page.getByRole("button", { name: "Done" }).first().tap();
  const amounts = page.locator("section", { has: page.getByRole("heading", { name: "Amounts" }) });
  await expect(amounts.getByText("Shipping & fees")).toBeVisible();
  await expect(amounts).toContainText("$7.50");
  await amounts.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "data/e2e/shots/fees-read.png" });
  expect((await sql<{ fees: number }>("select fees_cents fees from receipts where id = $1", [r!.id]))[0]!.fees).toBe(750);
  await sql("delete from receipts where id = $1", [r!.id]);
});
