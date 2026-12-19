import { execFileSync } from "node:child_process";
import { expect, test } from "playwright/test";
import { e2eEnv } from "./env.mjs";
import { sql } from "./helpers";

const run = (...args: string[]) => execFileSync("npx", ["tsx", "--conditions=react-server", ...args], { env: e2eEnv, encoding: "utf8" });

/** Signing up through a real invite link, then six months of demo receipts. */
test("join by invite and seed", async ({ browser }) => {
  test.setTimeout(60_000);
  for (const [name, email, role] of [
    ["Alex Admin", "alex@example.com", "admin"],
    ["Sam Rivera", "sam@example.com", "member"],
  ] as const) {
    const link = run("scripts/cli.ts", "create-invite", email, "--role", role).match(/http\S+\/invite\/\S+/)?.[0];
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(link!);
    await page.getByLabel("Your name").fill(name);
    await page.getByLabel("Password", { exact: true }).fill("correct horse battery");
    await page.getByLabel("Confirm password").fill("correct horse battery");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    if (role === "admin") await context.storageState({ path: "data/e2e/admin.json" });
    await context.close();
  }
  // The tour has its own test; here it would cover the tab bar.
  await sql(`update "user" set tour_seen_at = now()`);
  run("scripts/dev-seed.ts");
});
