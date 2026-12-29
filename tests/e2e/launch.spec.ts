import { readFileSync } from "node:fs";
import type { BrowserContext, Page } from "playwright/test";
import { IPHONES, LAUNCH_NAVY, launchImage } from "../../lib/launch";
import { expect, test } from "./helpers";

declare global {
  interface Window {
    launch: string[];
    alone: { from?: number; to?: number };
  }
}

/** Opened from the Home Screen, writing down what the launch screen does. */
async function installed(page: Page, on: "iphone" | "android") {
  await (page.context() as BrowserContext).addInitScript((on) => {
    if (on === "iphone") Object.defineProperty(navigator, "standalone", { value: true });
    else {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q) => (q === "(display-mode: standalone)" ? ({ matches: true, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList) : real(q));
    }
    window.launch = [];
    window.alone = {};
    // From when to when the launch screen is there by itself.
    new MutationObserver(() => {
      const first = document.documentElement.hasAttribute("data-launch-first");
      if (first) window.alone.from ??= performance.now();
      else if (window.alone.from) window.alone.to ??= performance.now();
    }).observe(document, { attributes: true, childList: true, subtree: true });
    document.addEventListener("animationstart", (e) => {
      if (e.animationName.startsWith("launch-")) window.launch.push(e.animationName);
      if (e.animationName === "launch-print") window.launch.push(`${document.documentElement.dataset.launch} ${document.querySelector<HTMLMetaElement>("meta[name=theme-color]")!.content} ${getComputedStyle(document.body).backgroundColor}`);
    });
  }, on);
}

/** The app as if the launch screen had never been there. */
async function gone(page: Page) {
  await expect(page.locator(".launch")).toBeHidden();
  const html = page.locator("html");
  await expect(html).not.toHaveAttribute("data-launch");
  await expect(html).not.toHaveAttribute("data-launch-bar");
  await expect(html).not.toHaveAttribute("data-launch-first");
  await expect(html).not.toHaveAttribute("style", /launch/);
  await expect(page.locator(`meta[name=theme-color][content="${LAUNCH_NAVY}"]`)).toHaveCount(0);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(246, 247, 248)");
}

for (const on of ["iphone", "android"] as const)
  test(`the receipt prints when the app starts, and only then (${on})`, async ({ page }) => {
    await installed(page, on);
    await page.goto("/?source=pwa");
    await expect.poll(() => page.evaluate(() => window.launch)).toEqual(["launch-here", "launch-print", `${on} ${LAUNCH_NAVY} rgb(12, 22, 41)`, "launch-lift", "launch-out"]);
    await gone(page);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    const { from, to } = await page.evaluate(() => window.alone);
    if (on === "iphone") {
      // iOS lets go of its own picture once there's an app to see: ours has to be drawn by then.
      const drawn = await page.evaluate(() => performance.getEntriesByName("first-contentful-paint")[0]!.startTime);
      expect(drawn).toBeLessThan(to!);
      expect(to! - from!).toBeLessThan(900); // not the timer that's there in case all else fails
    } else expect(from).toBeUndefined();
    for (const again of [() => page.reload(), () => page.goto("/receipts")]) {
      await again();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await gone(page);
      expect(await page.evaluate(() => window.launch)).toEqual([]);
    }
  });

test("with less motion the launch screen only fades", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installed(page, "iphone");
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => window.launch)).toEqual(["launch-here", "launch-out"]);
  await gone(page);
});

test("no launch screen in the browser", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await gone(page);
  expect(await page.evaluate(() => sessionStorage.getItem("rt.open"))).toBeNull();
});

test("every iPhone has a launch image that fits it", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("link[rel=apple-touch-startup-image]")).toHaveCount(IPHONES.length);
  for (const [w, h, d] of IPHONES) {
    const url = launchImage(w, h, d);
    await expect(page.locator(`link[rel=apple-touch-startup-image][href="${url}"]`)).toHaveAttribute("media", new RegExp(`${w}px.*${h}px.*: ${d}\\)`));
    expect((await page.request.get(url)).headers()["content-type"]).toBe("image/png");
    const png = readFileSync(`public${url}`);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)], url).toEqual([w * d, h * d]);
  }
  expect(readFileSync("app/globals.css", "utf8")).toContain(`--launch: ${LAUNCH_NAVY};`);
});
