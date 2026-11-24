import { expect, sheet, test, toast } from "./helpers";

test("change the overall budget, then add, remove and restore a category budget", async ({ page }) => {
  await page.goto("/budgets");
  const amount = sheet(page).locator("input[inputmode=decimal]");
  await page.getByRole("button", { name: "Edit overall budget" }).tap();
  await expect(amount).toHaveValue("3500");
  await amount.fill("1.2.3");
  await expect(sheet(page).getByRole("button", { name: "Save" })).toBeDisabled();
  await amount.fill("4000");
  await sheet(page).getByRole("button", { name: "Save" }).tap();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByText(/ of \$4,000/)).toBeVisible();

  await page.getByRole("button", { name: "Add a category budget" }).tap();
  const choice = sheet(page).locator("li button").first();
  const name = (await choice.innerText()).split("\n")[0]!;
  await choice.tap();
  await amount.fill("200");
  await sheet(page).getByRole("button", { name: "Save" }).tap();
  const edit = page.getByRole("button", { name: `Edit ${name} budget` });
  await edit.tap();
  await sheet(page).getByRole("button", { name: "Remove" }).tap();
  await expect(edit).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect(edit).toBeVisible();
});
