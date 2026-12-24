import { expect, sql, test } from "./helpers";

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
