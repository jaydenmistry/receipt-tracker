import type { Browser, Page } from "playwright/test";
import { ORIGIN } from "./env.mjs";
import { expect, sheet, sql, test } from "./helpers";

test.describe.configure({ mode: "serial" });

const shot = async (page: Page, name: string, fullPage = false) => {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `data/e2e/shots/${name}.png`, fullPage });
};
/** Someone's own phone: signed in nowhere, at its own address. */
async function phone(browser: Browser, address: string, userAgent?: string) {
  const context = await browser.newContext({ baseURL: ORIGIN, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "cf-connecting-ip": address }, userAgent });
  return context.newPage();
}
const tryCode = async (page: Page, code: string) => (await page.request.post("/api/auth/sign-in/phone-code", { data: { code }, headers: { origin: ORIGIN } })).status();
const shownCode = async (page: Page) => (await sheet(page).getByText(/^\d{4} \d{4}$/).textContent())!;

async function codeFor(page: Page, person: RegExp) {
  await page.goto("/settings/household");
  await page.getByRole("button", { name: "Set up a phone" }).tap();
  await sheet(page).getByRole("radio", { name: person }).tap();
  await sheet(page).getByRole("button", { name: "Make a code" }).tap();
  return shownCode(page);
}

test("a new person's phone: code, fingerprint, tour", async ({ page, browser }) => {
  test.setTimeout(60_000); // the whole setup, on two phones
  await page.goto("/settings/household");
  await page.getByRole("button", { name: "Set up a phone" }).tap();
  await expect(sheet(page).getByRole("radio", { name: /Alex/ })).toHaveCount(0); // never an admin
  await sheet(page).getByRole("radio", { name: "Someone new" }).tap();
  await sheet(page).getByLabel("Name").fill("Robin Field");
  await sheet(page).getByLabel("Email").fill("robin@example.com");
  await shot(page, "setup-who");
  await sheet(page).getByRole("button", { name: "Make a code" }).tap();
  const code = await shownCode(page);
  await shot(page, "setup-code");
  // Only a keyed hash is stored.
  expect((await sql<{ h: string }>("select code_hash h from phone_codes"))[0]!.h).toMatch(/^[0-9a-f]{64}$/);

  const theirs = await phone(browser, "198.51.100.1", "Mozilla/5.0 (Linux; Android 16; SM-S931U) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36");
  await theirs.goto("/setup");
  await expect(theirs.getByRole("heading", { name: "Put Receipts on your Home Screen" })).toBeVisible();
  await expect(theirs.getByText("Tap the three lines at the bottom right")).toBeVisible();
  await shot(theirs, "setup-samsung");

  const cdp = await theirs.context().newCDPSession(theirs);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });

  await theirs.goto("/?source=pwa"); // what the Home Screen icon opens
  await expect(theirs).toHaveURL(/\/login\?source=pwa/);
  await theirs.getByLabel("Type the code you were given").fill("1234 567");
  await shot(theirs, "setup-type");
  await theirs.getByLabel("Type the code you were given").fill(code);
  await expect(theirs.getByRole("heading", { name: "Hi, Robin" })).toBeVisible();
  await expect(sheet(page).getByText("Robin is signed in")).toBeVisible({ timeout: 8000 });
  await shot(theirs, "setup-welcome");
  await theirs.getByRole("button", { name: "Yes" }).tap();

  const tour = theirs.getByRole("region", { name: "Short tour" });
  await expect(tour).toContainText("Tap the camera");
  await shot(theirs, "tour-1");
  await tour.getByRole("button", { name: "Next" }).tap();
  await expect(tour).toContainText("Everything the family has saved is here.");
  await expect(theirs).toHaveURL(/\/receipts$/);
  await shot(theirs, "tour-2");
  await tour.getByRole("button", { name: "Next" }).tap();
  await expect(theirs).toHaveURL(/\/review$/);
  await tour.getByRole("button", { name: "Next" }).tap();
  await expect(tour).toContainText("See what you owe");
  await shot(theirs, "tour-4");
  await tour.getByRole("button", { name: "Done" }).tap();
  await expect(tour).toHaveCount(0);
  await expect(theirs).toHaveURL(`${ORIGIN}/`);
  await expect.poll(async () => (await sql("select 1 from \"user\" where email = 'robin@example.com' and tour_seen_at is not null")).length).toBe(1);
  await theirs.reload();
  await expect(theirs.getByRole("heading", { name: "Home" }).first()).toBeVisible();
  await expect(tour).toHaveCount(0);
  await theirs.goto("/settings/account");
  await theirs.getByRole("button", { name: "Show the tour again" }).tap();
  await tour.getByRole("button", { name: "Skip" }).tap();
  await expect(tour).toHaveCount(0);

  // A year, and the fingerprint gets them back in.
  const session = (await theirs.context().cookies()).find((c) => c.name.endsWith("session_token"))!;
  expect(session.expires - Date.now() / 1000).toBeGreaterThan(360 * 86_400);
  await theirs.context().clearCookies();
  await theirs.goto("/?source=pwa");
  await theirs.getByRole("button", { name: "Use fingerprint or face" }).tap();
  await expect(theirs.getByRole("navigation", { name: "Main" })).toBeVisible();
  // The same code doesn't work again.
  const other = await phone(browser, "198.51.100.2");
  expect(await tryCode(other, code)).toBe(401);
});

test("a lost phone is signed out, and a new code replaces the old", async ({ page, browser }) => {
  const first = await codeFor(page, /Robin/);
  await page.goto("/settings/household");
  await page.getByRole("button", { name: "Set up a phone" }).tap();
  await sheet(page).getByRole("radio", { name: /Robin/ }).tap();
  await sheet(page).getByRole("switch", { name: /Sign out their other devices/ }).tap();
  await sheet(page).getByRole("button", { name: "Make a code" }).tap();
  const second = await shownCode(page);
  expect(await sql("select 1 from session s join \"user\" u on u.id = s.user_id where u.email = 'robin@example.com'")).toHaveLength(0);
  const theirs = await phone(browser, "198.51.100.3");
  if (first !== second) expect(await tryCode(theirs, first)).toBe(401);
  // Run out.
  await sql("update phone_codes set expires_at = now() - interval '1 second' where used_at is null and cancelled_at is null");
  expect(await tryCode(theirs, second)).toBe(401);
});

test("codes never open an admin's account, and guessing gets nowhere", async ({ page, browser }) => {
  const code = await codeFor(page, /Robin/);
  // Made an admin after the code was made.
  await sql("update \"user\" set role = 'admin' where email = 'robin@example.com'");
  const theirs = await phone(browser, "198.51.100.4");
  expect(await tryCode(theirs, code)).toBe(401);
  await sql("update \"user\" set role = 'member' where email = 'robin@example.com'");
  // A page on another site can't use a code either.
  const foreign = await theirs.request.post("/api/auth/sign-in/phone-code", { data: { code }, headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors" } });
  expect(foreign.status()).toBe(403);

  // Five wrong from one address: it has to wait, even with the right code.
  const wrong = code === "0000 0000" ? "1" : "00000000";
  const guesser = await phone(browser, "198.51.100.5");
  for (let i = 0; i < 5; i++) expect(await tryCode(guesser, wrong)).toBe(401);
  expect(await tryCode(guesser, code)).toBe(429);
  // Ten from anywhere: the code is gone, and the admins hear about it.
  const another = await phone(browser, "198.51.100.6");
  for (let i = 0; i < 4; i++) expect(await tryCode(another, wrong)).toBe(401);
  const right = await phone(browser, "198.51.100.7");
  expect(await tryCode(right, code)).toBe(401);
  expect(await sql("select 1 from phone_codes where cancelled_for = 'guesses'")).toHaveLength(1);
  expect(await sql("select 1 from jobs where type = 'notify' and payload->>'title' = 'Setup codes cancelled'")).toHaveLength(1);
  await expect(sheet(page).getByText("This code has run out.")).toBeVisible({ timeout: 8000 });
  await page.goto("/settings/system");
  await expect(page.getByText("Robin Field: cancelled after too many wrong codes")).toBeVisible();

  await page.goto("/settings/household");
  await expect(page.getByRole("button", { name: /Robin Field/ })).toBeVisible();
  await sql("update \"user\" set disabled = true where email = 'robin@example.com'");
});

test("the right steps for each browser", async ({ browser }) => {
  for (const [ua, text] of [
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1", "Tap the three dots at the bottom, then Share"],
    ["Mozilla/5.0 (Linux; Android 16; SM-S931U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36", "Tap the three dots at the top right"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36", "Open this on a phone"],
  ] as const) {
    const page = await phone(browser, "198.51.100.8", ua);
    await page.goto("/setup");
    await expect(page.getByText(text)).toBeVisible();
    if (ua.includes("iPhone")) await shot(page, "setup-iphone");
    await page.context().close();
  }
});

test("a Google sign-in that fails says why, and accounts are ready to be linked", async ({ browser }) => {
  const page = await phone(browser, "203.0.113.90");
  // From the icon the code comes first, but not when there's something to say about Google.
  await page.goto("/login?source=pwa&error=access_denied");
  await expect(page.getByText("Google sign-in was cancelled.")).toBeVisible();
  await page.goto("/login?error=anything&error_description=Call+555-0100");
  await expect(page.getByText("Google sign-in didn’t work.")).toBeVisible();
  await expect(page.getByText("555-0100")).toHaveCount(0);
  await page.context().close();
  expect((await sql<{ v: boolean }>(`select email_verified v from "user" where email in ('alex@example.com', 'sam@example.com', 'robin@example.com')`)).map((u) => u.v)).toEqual([true, true, true]);
});
