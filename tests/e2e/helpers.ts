import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { type Browser, type BrowserContext, type Page, test as base, expect } from "playwright/test";
import pg from "pg";
import { e2eEnv } from "./env.mjs";

export { expect };

/**
 * Every test also fails on an uncaught error or a console error, unless it's
 * this computer's own network that changed (Docker starting something), or the
 * photo of somebody else's receipt: their test can make it private while it's
 * in the list here.
 */
export const test = base.extend<{ noErrors: void }>({
  noErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      page.on("console", (m) => {
        if (m.type() === "error" && !/Permissions-Policy|ERR_NETWORK_CHANGED/.test(m.text())) errors.push(`${m.text()} ${m.location().url}`);
      });
      await use();
      const counts = await Promise.all(
        errors.map(async (e) => {
          const photo = /404 \(Not Found\) \S+\/api\/files\/([0-9a-f-]{36})\//.exec(e)?.[1];
          return !photo || (await sql(`select 1 from receipt_files f join receipts r on r.id = f.receipt_id join "user" u on u.id = r.uploaded_by_id where f.id = $1 and u.email = 'alex@example.com'`, [photo])).length > 0;
        }),
      );
      expect(errors.filter((_, i) => counts[i])).toEqual([]);
    },
    { auto: true },
  ],
});

export async function sql<T extends pg.QueryResultRow>(text: string, values: unknown[] = []): Promise<T[]> {
  // In the app's time zone, so `current_date` is its today as well: in the evening the database's own is already tomorrow.
  const db = new pg.Client({ connectionString: e2eEnv.DATABASE_URL, options: `-c timezone=${process.env.TZ || "America/New_York"}` });
  await db.connect();
  try {
    return (await db.query<T>(text, values)).rows;
  } finally {
    await db.end();
  }
}

/** Someone of a test's own, on their own phone: what they keep private isn't in anyone else's lists. `ip`: sign-ups are limited per address. */
export async function joinAs(browser: Browser, name: string, email: string, ip: string): Promise<{ context: BrowserContext; page: Page }> {
  const { stdout } = await promisify(execFile)("npx", ["tsx", "--conditions=react-server", "scripts/cli.ts", "create-invite", email], { env: e2eEnv });
  const context = await browser.newContext({ baseURL: "http://localhost:3200", storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, extraHTTPHeaders: { "cf-connecting-ip": ip } });
  const page = await context.newPage();
  await page.goto(stdout.match(/http\S+\/invite\/\S+/)![0]);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await page.getByLabel("Confirm password").fill("correct horse battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await sql(`update "user" set tour_seen_at = now() where email = $1`, [email]);
  return { context, page };
}

export const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name });
/** The open sheet (the photo viewer is a dialog too). */
export const sheet = (page: Page) => page.locator("dialog[open]");
/** The receipt just saved has arrived. The list alone doesn't say so: it has what was added earlier today too. */
export async function added(page: Page) {
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Added today" })).toBeVisible();
}
export const toast = (page: Page) => page.locator("div.fixed[role=status]");

/** A finger held down in one place. Gives back what lifts it again. */
export async function hold(page: Page, x: number, y: number, ms = 600): Promise<() => Promise<void>> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await page.waitForTimeout(ms);
  return async () => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
  };
}

/** A finger drag, sent as real touch events. */
export async function swipe(page: Page, from: [number, number], to: [number, number], steps = 6) {
  const cdp = await page.context().newCDPSession(page);
  const at = (i: number) => [{ x: from[0] + ((to[0] - from[0]) * i) / steps, y: from[1] + ((to[1] - from[1]) * i) / steps }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(i) });
    await page.waitForTimeout(12);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}
