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
