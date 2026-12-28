// Photographs the launch screen (components/Launch) before it moves, once per
// iPhone screen, for iOS to show while the page loads. Needs the app running
// and public/fonts/sf-pro.woff2. In Safari's engine, from Playwright's image:
//   docker run --rm --network host -v "$PWD":/w -w /w -u "$(id -u):$(id -g)" -e HOME=/tmp mcr.microsoft.com/playwright:v<version>-noble node scripts/make-launch-images.mjs
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { webkit } from "playwright";

const base = process.env.APP_URL ?? "http://localhost:3000";
const list = readFileSync("lib/launch.ts", "utf8").match(/IPHONES[^=]*= \[([\s\S]*?)\n\];/)[1];
const phones = [...list.matchAll(/\[(\d+), (\d+), (\d)\]/g)].map((m) => m.slice(1).map(Number));

mkdirSync("public/icons/launch", { recursive: true });
const browser = await webkit.launch();
await Promise.all(
  phones.map(async ([width, height, density]) => {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: density });
    // Over plain http Safari would look for the styles on https.
    await page.route(`${base}/login`, async (route) => {
      const res = await route.fetch();
      const headers = res.headers();
      headers["content-security-policy"] = headers["content-security-policy"]?.replace("upgrade-insecure-requests", "");
      await route.fulfill({ response: res, headers });
    });
    await page.goto(`${base}/login`, { waitUntil: "load" });
    const font = await page.evaluate(async () => {
      document.documentElement.setAttribute("data-launch", "iphone");
      for (const el of document.querySelectorAll(".launch, .launch *")) el.style.animation = "none";
      for (const el of document.querySelectorAll("nextjs-portal")) el.remove();
      return (await document.fonts.load('650 30px "SF Pro"', "Receipts")).length;
    });
    if (!font) throw new Error("SF Pro didn't load: run scripts/subset-font.sh first");
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const path = `public/icons/launch/${width * density}x${height * density}.png`;
    await page.screenshot({ path });
    console.log("wrote", path, Math.round(statSync(path).size / 1024), "KB");
  }),
);
await browser.close();
