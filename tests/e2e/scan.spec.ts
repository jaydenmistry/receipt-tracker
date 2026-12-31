import { readFileSync } from "node:fs";
import type { Page } from "playwright/test";
import { added, expect, hold, joinAs, sheet, sql, test, toast } from "./helpers";

const PHOTO = "tests/fixtures/grocery.jpg";

test("photograph a receipt, leave and come back, save, and catch the duplicate", async ({ page }) => {
  await page.goto("/scan");
  await page.locator("input[capture]").first().setInputFiles(PHOTO);
  await expect(sheet(page)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByText("Not saved yet")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).tap();
  await page.getByRole("button", { name: "Save receipt" }).tap();
  await added(page);
  await expect(sheet(page)).toHaveCount(0);

  await page.locator("input[capture]").first().setInputFiles(PHOTO);
  await page.getByRole("button", { name: "Save receipt" }).tap();
  await expect(page.getByText("Already saved")).toBeVisible();
});

test("several uploads can be discarded", async ({ page }) => {
  await page.goto("/scan");
  await page.locator("input[multiple]").first().setInputFiles(["first.jpg", "second.jpg"].map((name) => ({ name, mimeType: "image/jpeg", buffer: readFileSync(PHOTO) })));
  await expect(sheet(page).getByRole("radio", { checked: true })).toContainText("2 separate receipts");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Discard" }).tap();
  await expect(page.getByText("Not saved yet")).toHaveCount(0);
});

test("a photo from an iPhone's library is saved, even where the browser can't show it", async ({ page }) => {
  // With an empty box at the end, so it isn't the same file shortcut.spec.ts sends.
  const buffer = Buffer.concat([readFileSync("tests/fixtures/sideways.heic"), Buffer.from("\0\0\0\x0cfreescan")]);
  await page.goto("/scan");
  await page.locator("input[multiple]").first().setInputFiles({ name: "IMG_0412.HEIC", mimeType: "image/heic", buffer });
  await expect(sheet(page).getByRole("heading", { name: "New receipt" })).toBeVisible();
  await page.screenshot({ path: "data/e2e/shots/heic.png" });
  await page.getByRole("button", { name: "Save receipt" }).tap();
  await added(page);
  const [kept] = await sql<{ id: string }>(`select receipt_id id from receipt_files where mime = 'image/heic' and bytes = $1`, [buffer.length]);
  await page.goto(`/receipts/${kept!.id}`);
  const shown = page.locator('main img[src*="/api/files/"]').first();
  await expect.poll(() => shown.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight].join("x"))).toMatch(/^(600x800|480x640)$/);
  await page.screenshot({ path: "data/e2e/shots/heic-saved.png" });
});

test("a pasted picture is an upload", async ({ page }) => {
  /** What the browser sends when someone presses Ctrl+V. */
  const paste = (on: string, text?: string) =>
    page.locator(on).evaluate(async (el, t) => {
      const canvas = new OffscreenCanvas(300, 500);
      const c = canvas.getContext("2d")!;
      c.fillStyle = "#fff";
      c.fillRect(0, 0, 300, 500);
      const data = new DataTransfer();
      data.items.add(new File([await canvas.convertToBlob({ type: "image/png" })], "image.png", { type: "image/png" }));
      if (t) data.setData("text/plain", t);
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, text);
  await page.goto("/scan");
  await paste("body");
  await expect(sheet(page).getByRole("heading", { name: "New receipt" })).toBeVisible();
  await expect(sheet(page).getByAltText("Page 1")).toBeVisible();
  // Another one, while that's open.
  await paste("body");
  await expect(sheet(page).getByRole("heading", { name: "One receipt, 2 pages" })).toBeVisible();
  // Text with a picture beside it, pasted into the note, stays text.
  await paste("#note", "Birthday gift");
  await page.waitForTimeout(300);
  await expect(sheet(page).getByRole("heading", { name: "One receipt, 2 pages" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Discard" }).tap();
  await expect(page.getByText("Not saved yet")).toHaveCount(0);
});

test("a blurry photo is pointed out before it's saved", async ({ page }) => {
  const { default: sharp } = await import("sharp");
  await page.goto("/scan");
  const hint = sheet(page).getByText("Looks blurry. Take it again?");
  await page.locator("input[capture]").first().setInputFiles({ name: "blurry.jpg", mimeType: "image/jpeg", buffer: await sharp(PHOTO).resize({ width: 2400 }).blur(12).jpeg().toBuffer() });
  await expect(hint).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "data/e2e/shots/blurry.png" });
  const chooser = page.waitForEvent("filechooser");
  await sheet(page).getByRole("button", { name: "Retake" }).tap();
  await (await chooser).setFiles(PHOTO);
  await expect(sheet(page).getByAltText("Page 1")).toBeVisible();
  await expect(hint).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Discard" }).tap();
});

const addTab = (page: Page) => page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Add a receipt" });

test("the camera opens from any page, and the receipt is printed once it's read", async ({ browser }) => {
  test.setTimeout(60_000);
  // Someone of our own: what was added today is per person.
  const { context, page } = await joinAs(browser, "Ivo Lund", "ivo@example.com", "203.0.113.190");
  const { default: sharp } = await import("sharp");
  const photo = (hue: string) => sharp({ create: { width: 700, height: 1000, channels: 3, background: hue } }).jpeg().toBuffer();
  const read = (store: string, status = "filed") =>
    sql(`update receipts set status = $2, merchant_name = $1, total_cents = 1407, purchase_date = current_date, visibility = 'private', review_reasons = $3
      where id = (select id from receipts where status = 'processing' and uploaded_by_id = (select id from "user" where email = 'ivo@example.com') order by created_at desc limit 1)`, [store, status, status === "filed" ? [] : ["low_confidence"]]);

  await page.goto("/more");
  let chooser = page.waitForEvent("filechooser");
  await addTab(page).tap();
  await (await chooser).setFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: await photo("#dfe7d8") });
  // Right there, over the page they were on.
  await expect(sheet(page).getByRole("heading", { name: "New receipt" })).toBeVisible();
  await expect(page).toHaveURL(/\/more$/);
  await sheet(page).getByRole("button", { name: "Save receipt" }).tap();
  await expect(page).toHaveURL(/\/scan$/);
  const row = page.locator("#g-recent").locator("..").getByRole("link");
  await expect(row).toContainText("Reading receipt…");
  await expect(row.locator("img")).toBeVisible(); // which paper it is
  await page.waitForTimeout(500);
  await page.screenshot({ path: "data/e2e/shots/slip-reading.png" });
  await read("Marigold Market");
  await expect(page.locator(".receipt-shadow", { hasText: "Marigold Market" })).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(1100);
  await page.screenshot({ path: "data/e2e/shots/slip-filed.png" });
  await expect(row).toContainText("Filed · $14.07", { timeout: 6000 });
  // Once, not again at the next look.
  await page.waitForTimeout(3500);
  await expect(page.locator(".receipt-shadow")).toHaveCount(0);
  await expect(row).toContainText("Filed · $14.07");

  // Somewhere else by the time it's done: a toast says so.
  chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Take another" }).tap();
  await (await chooser).setFiles({ name: "b.jpg", mimeType: "image/jpeg", buffer: await photo("#e7d8df") });
  await sheet(page).getByRole("button", { name: "Save receipt" }).tap();
  await expect(row).toHaveCount(2);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await read("Harbor Tools", "needs_review");
  await expect(toast(page)).toContainText("Harbor Tools has something to check", { timeout: 8000 });

  // Checked in the meantime. A reload shows how both stand, not that they're being read.
  await sql("update receipts set status = 'filed', review_reasons = '{}' where merchant_name = 'Harbor Tools'");
  await page.goto("/scan");
  await expect(row.filter({ hasText: "Harbor Tools" })).toContainText("Filed", { timeout: 2000 });
  await page.reload();
  await expect(row).toHaveCount(2);
  await expect(page.getByText("Reading receipt…")).toHaveCount(0);
  await sql("delete from receipts where uploaded_by_id = (select id from \"user\" where email = 'ivo@example.com')");
  await context.close();
});

test("holding the camera button offers the other ways to add one", async ({ page }) => {
  await page.goto("/");
  const box = (await addTab(page).boundingBox())!;
  await (await hold(page, box.x + box.width / 2, box.y + 20))();
  await expect(sheet(page).getByRole("button", { name: "Choose photos or a PDF" })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "data/e2e/shots/add-menu.png" });
  await sheet(page).getByRole("link", { name: "See what you added today" }).tap();
  await expect(page).toHaveURL(/\/scan$/);
  await expect(sheet(page)).toHaveCount(0);
});

test("what's being read is asked about again when they come back hours later", async ({ browser }) => {
  const { context, page } = await joinAs(browser, "Una Birch", "una@example.com", "203.0.113.194");
  const { default: sharp } = await import("sharp");
  await page.clock.install();
  await page.goto("/");
  await page.locator("input[capture]").first().setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: await sharp({ create: { width: 700, height: 1000, channels: 3, background: "#dcd6e7" } }).jpeg().toBuffer() });
  await sheet(page).getByRole("switch", { name: "Private" }).tap();
  await sheet(page).getByRole("button", { name: "Save receipt" }).tap();
  await added(page);
  const row = page.locator("#g-recent").locator("..").getByRole("link");
  await expect(row).toContainText("Reading receipt…");
  await page.clock.fastForward("02:00:00");
  await sql(`update receipts set status = 'filed', merchant_name = 'Late Bakery', total_cents = 640, purchase_date = current_date where uploaded_by_id = (select id from "user" where email = 'una@example.com')`);
  await page.waitForTimeout(3500); // it has stopped asking by itself
  await expect(row).toContainText("Reading receipt…");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(row).toContainText("Filed · $6.40", { timeout: 8000 });

  // And the next receipt starts as theirs, shared, whatever the last one was.
  await page.goto("/more");
  const again = async () => page.locator("input[capture]").first().setInputFiles({ name: "b.jpg", mimeType: "image/jpeg", buffer: await sharp({ create: { width: 700, height: 1000, channels: 3, background: "#e7dcd6" } }).jpeg().toBuffer() });
  await again();
  await sheet(page).getByRole("switch", { name: "Private" }).tap();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Discard" }).tap();
  await again();
  await expect(sheet(page).getByRole("switch", { name: "Private" })).not.toBeChecked();
  await sql(`delete from receipts where uploaded_by_id = (select id from "user" where email = 'una@example.com')`);
  await context.close();
});
