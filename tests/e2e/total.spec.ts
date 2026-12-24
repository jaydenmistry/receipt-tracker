import sharp from "sharp";
import { added, expect, joinAs, sheet, sql, test } from "./helpers";

/** A small receipt in the middle of a big table. */
const onTable = () => {
  const lines = ["LARK GROCER", "", "BREAD              4.00", "CHEESE             7.25", "", "TOTAL             11.25", "", "THANK YOU"];
  const text = lines.map((l, i) => `<text x="30" y="${60 + i * 34}" font-size="24" font-family="monospace" xml:space="preserve">${l}</text>`).join("");
  return sharp({ create: { width: 1200, height: 1600, channels: 3, background: "#8a6544" } })
    .composite([{ input: Buffer.from(`<svg width="420" height="340"><rect width="420" height="340" fill="#fbfaf7"/>${text}</svg>`), left: 390, top: 700 }])
    .jpeg()
    .toBuffer();
};

test("the total can be read next to the question about it", async ({ browser }) => {
  const { context, page } = await joinAs(browser, "Noor Sable", "noor@example.com", "203.0.113.193");
  await page.goto("/scan");
  await page.locator("input[capture]").first().setInputFiles({ name: "table.jpg", mimeType: "image/jpeg", buffer: await onTable() });
  await sheet(page).getByRole("button", { name: "Save receipt" }).tap();
  await added(page);
  const [r] = await sql<{ id: string }>(`update receipts set status = 'needs_review', review_reasons = '{low_confidence}', visibility = 'private', merchant_name = 'Lark Grocer', total_cents = 1125, purchase_date = current_date, extraction_source = 'claude'
    where uploaded_by_id = (select id from "user" where email = 'noor@example.com') returning id`);
  // Text recognition is only in the server's image, so here it's told where the total is.
  await page.route("**/api/receipts/*/total?page=*", (route) => route.fulfill({ json: { spot: { x: 0.52, y: 0.572, w: 0.075, h: 0.018 }, text: null } }));
  await page.goto(`/review?id=${r!.id}`);
  await expect(page.getByRole("heading", { name: "Is the total $11.25?" })).toBeVisible();
  const mark = page.locator("article [data-spot]");
  await expect(mark).toBeVisible();
  await page.waitForTimeout(900);
  await page.screenshot({ path: "data/e2e/shots/total-marked.png" });
  const photo = page.locator("article img[data-photo]");
  const [img, frame, at] = [await photo.boundingBox(), await photo.locator("xpath=../..").boundingBox(), await mark.boundingBox()];
  expect(img!.width).toBeGreaterThan(frame!.width * 2); // the paper fills the card, not the table
  expect(at!.y).toBeGreaterThan(frame!.y);
  expect(at!.y + at!.height).toBeLessThan(frame!.y + frame!.height);
  // Opened, it's as wide as the screen, and pinching goes on from there.
  await page.getByRole("button", { name: "View the photo full screen" }).tap();
  await expect.poll(async () => (await page.locator("dialog[open] img").boundingBox())!.width).toBeGreaterThan(390 * 2);
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);

  // The last one: a check mark, and nothing left.
  await page.getByRole("button", { name: "Yes", exact: true }).tap();
  await expect(page.getByRole("heading", { name: "All caught up" })).toBeVisible();
  await sql("delete from receipts where id = $1", [r!.id]);
  await context.close();
});

test("someone else's photo isn't looked at for them", async ({ page }) => {
  const [f] = await sql<{ id: string; receipt_id: string }>("select id, receipt_id from receipt_files where kind = 'page' limit 1");
  const ask = (receipt: string, file: string) => page.request.get(`/api/receipts/${receipt}/total?page=${file}`).then((x) => x.status());
  if (f) expect(await ask("00000000-0000-4000-8000-000000000000", f.id)).toBe(404);
  expect(await ask("nonsense", "nonsense")).toBe(404);
});
