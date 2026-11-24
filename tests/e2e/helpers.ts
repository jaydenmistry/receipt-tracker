import { type Page, test as base, expect } from "playwright/test";
import pg from "pg";
import { e2eEnv } from "./env.mjs";

export { expect };

/** Every test also fails on an uncaught error or a console error. */
export const test = base.extend<{ noErrors: void }>({
  noErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      page.on("console", (m) => {
        if (m.type() === "error" && !/Permissions-Policy/.test(m.text())) errors.push(m.text());
      });
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

export async function sql<T extends pg.QueryResultRow>(text: string, values: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: e2eEnv.DATABASE_URL });
  await db.connect();
  try {
    return (await db.query<T>(text, values)).rows;
  } finally {
    await db.end();
  }
}

export const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name });
/** The open sheet (the photo viewer is a dialog too). */
export const sheet = (page: Page) => page.locator("dialog[open]");
export const toast = (page: Page) => page.locator("div.fixed[role=status]");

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
