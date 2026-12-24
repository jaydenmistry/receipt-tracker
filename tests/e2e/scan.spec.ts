import { readFileSync } from "node:fs";
import { expect, sheet, test } from "./helpers";

const PHOTO = "tests/fixtures/grocery.jpg";

test("photograph a receipt, leave and come back, save, and catch the duplicate", async ({ page }) => {
  await page.goto("/scan");
  await page.locator("input[capture]").first().setInputFiles(PHOTO);
  await expect(sheet(page)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByText("Not saved yet")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).tap();
  await page.getByRole("button", { name: "Save receipt" }).tap();
  await expect(page.getByText("Just added")).toBeVisible();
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
  await expect(page.getByRole("button", { name: "Take photo" })).toBeVisible();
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
  await expect(page.getByRole("button", { name: "Take photo" })).toBeVisible();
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
