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

  await page.getByRole("button", { name: "Looks right" }).tap();
  await expect(page.getByText("2 receipts to check")).toBeVisible();
  const second = await top();
  await page.getByRole("button", { name: "Later" }).tap();
  await expect.poll(top).not.toBe(second);
  await expect.poll(async () => (await sql<{ n: number }>("select count(*)::int n from receipts where status = 'needs_review'"))[0]!.n).toBe(2);
});
