import type { BrowserContext } from "playwright/test";
import { expect, sheet, sql, test } from "./helpers";

/** Takes away what iOS 16.4 and Chrome 111 don't have yet. Runs in the page. */
function older() {
  const gone: [object, string[]][] = [
    [Map, ["groupBy"]],
    [Object, ["groupBy"]],
    [Promise, ["withResolvers", "try"]],
    [Array, ["fromAsync"]],
    [Set.prototype, ["union", "intersection", "difference", "symmetricDifference", "isSubsetOf", "isSupersetOf", "isDisjointFrom"]],
    [String.prototype, ["isWellFormed", "toWellFormed"]],
    [URL, ["canParse", "parse"]],
    [RegExp, ["escape"]],
    [AbortSignal, ["any"]],
    [Object.getPrototypeOf(Object.getPrototypeOf([].values())) as object, ["map", "filter", "take", "drop", "flatMap", "reduce", "toArray", "forEach", "some", "every", "find"]],
  ];
  for (const [from, names] of gone) for (const name of names) Reflect.deleteProperty(from, name);
}

test("the app works on phones a few years behind", async ({ page }) => {
  test.setTimeout(60_000);
  await (page.context() as BrowserContext).addInitScript(older);
  const pages = ["/", "/receipts", "/receipts?q=milk", "/review", "/scan", "/payback", "/budgets", "/insights", "/stores", "/bank", "/returns", "/warranties", "/taxes", "/exports", "/more", "/settings", "/settings/account"];
  for (const path of pages) {
    await page.goto(path);
    expect(await page.evaluate(() => "groupBy" in Map), path).toBe(false);
    await expect(page.getByRole("navigation", { name: "Main" }), path).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 }), path).toBeVisible();
    await expect(page.getByText("That didn’t load"), path).toHaveCount(0);
  }
  // What's worked out while it's open, too.
  const [r] = await sql<{ id: string }>(`select id from receipts where status = 'filed' and total_cents > 0 and uploaded_by_id = (select id from "user" where email = 'alex@example.com') and deleted_at is null order by created_at limit 1`);
  await page.goto(`/receipts/${r!.id}`);
  await page.getByRole("button", { name: /^For/ }).tap();
  await sheet(page).getByRole("button", { name: "Split it" }).tap();
  await sheet(page).getByRole("group", { name: "For", exact: true }).getByRole("button", { pressed: false }).first().tap();
  await expect(sheet(page).getByRole("radio", { name: "Evenly" })).toBeVisible();
});
