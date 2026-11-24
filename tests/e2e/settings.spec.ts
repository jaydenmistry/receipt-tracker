import { expect, sheet, test, toast } from "./helpers";

test("change someone's role, disable them and undo", async ({ page }) => {
  await page.goto("/settings/household");
  const sam = page.getByRole("button", { name: /Sam Rivera/ });
  await sam.tap();
  await sheet(page).locator("label", { hasText: "Viewer" }).tap();
  await expect(sam).toContainText("Viewer");
  await sheet(page).getByRole("button", { name: "Disable Sam's account" }).tap();
  await expect(sam).toContainText("Disabled");
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect(sam).toContainText("Viewer");

  // Nobody can lock themselves out.
  await page.getByRole("button", { name: /\(you\)/ }).tap();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: /Disable/ })).toHaveCount(0);
});

test("add a subcategory, archive it and undo", async ({ page }) => {
  await page.goto("/settings/categories");
  const groceries = page.locator("section[aria-label=Groceries]");
  await groceries.getByRole("button", { name: "Add a subcategory" }).tap();
  await sheet(page).getByLabel("Name").fill("Snacks");
  await sheet(page).getByRole("button", { name: "Add", exact: true }).tap();
  const snacks = groceries.getByRole("button", { name: /^Snacks/ });
  await snacks.tap();
  await sheet(page).getByRole("button", { name: "Archive Snacks" }).tap();
  await expect(snacks).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect(snacks).toBeVisible();
});
