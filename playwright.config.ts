import { defineConfig } from "playwright/test";
import { version } from "playwright/package.json";

/**
 * Browser tests on a phone-sized screen, against a production build:
 *   npm run test:e2e
 * tests/e2e/serve.mjs starts the app on :3200 with its own database
 * (receipts_e2e, recreated every run), so the dev data is never touched. The
 * browser runs in Playwright's Docker image, so nothing needs installing.
 */
const baseURL = "http://localhost:3200";
const browser = `docker run --rm --init --network host --name receipts-e2e-browser -v "${process.cwd()}/node_modules:/w/node_modules:ro" -w /w mcr.microsoft.com/playwright:v${version}-noble node node_modules/playwright/cli.js run-server --host 127.0.0.1 --port 3201`;
const gracefulShutdown = { signal: "SIGTERM", timeout: 5_000 } as const;

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "data/e2e/results",
  timeout: 30_000,
  workers: 3,
  reporter: "list",
  use: {
    baseURL,
    connectOptions: { wsEndpoint: "ws://127.0.0.1:3201/" },
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    screenshot: "only-on-failure",
  },
  webServer: [
    { command: "node tests/e2e/serve.mjs", url: `${baseURL}/api/health`, timeout: 60_000, stdout: "ignore", gracefulShutdown },
    { command: browser, url: "http://127.0.0.1:3201/", timeout: 60_000, stdout: "ignore", gracefulShutdown },
  ],
  projects: [
    { name: "setup", testMatch: "setup.ts" },
    { name: "phone", testMatch: "*.spec.ts", dependencies: ["setup"], use: { storageState: "data/e2e/admin.json" } },
  ],
});
