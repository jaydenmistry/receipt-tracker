import { readFileSync } from "node:fs";
import type { Page } from "playwright/test";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { APPLES_PAGE, INSTALL_LINK } from "../../lib/shortcut/link";
import { expect, joinAs, sql, test } from "./helpers";

test.describe.configure({ mode: "serial" });

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Mobile/15E148 Safari/604.1";
const EMAIL = "imani@example.com";
let page: Page;
let link: string;
let shade = 0;

const photo = () => sharp({ create: { width: 600, height: 900, channels: 3, background: { r: (shade += 11), g: 120, b: 160 } } }).jpeg().toBuffer();
async function pdf() {
  const doc = await PDFDocument.create();
  doc.addPage([300, 500]).drawText(`Receipt ${(shade += 11)}`, { x: 20, y: 440 });
  return Buffer.from(await doc.save());
}

/** What the Shortcut does: its whole link as the key, one file in a form. No sign-in goes along. */
async function send(file: Buffer | null, name = "IMG_0412.HEIC", as = link) {
  const form = new FormData();
  if (file) form.set("file", new File([new Uint8Array(file)], name));
  const res = await fetch("http://localhost:3200/api/shortcut", { method: file ? "POST" : "GET", headers: { authorization: `Bearer ${as}`, "user-agent": "BackgroundShortcutRunner/4000 CFNetwork/3860 Darwin/27.0.0" }, body: file ? form : undefined });
  return { status: res.status, ...((await res.json()) as { added?: string; problem?: string; ok?: boolean }) };
}
const shown = async () => (link = await page.getByLabel("Your private link").inputValue());

test.beforeAll(async ({ browser }) => {
  ({ page } = await joinAs(browser, "Imani Cole", EMAIL, "203.0.113.204"));
});

test("she makes a private link on her iPhone", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3200", storageState: await page.context().storageState(), viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: IPHONE, permissions: ["clipboard-read", "clipboard-write"] });
  page = await context.newPage();
  await page.goto("/settings");
  await page.getByRole("link", { name: "iPhone Shortcut" }).tap();
  await expect(page.getByRole("heading", { name: "Set it up" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn it off" })).toHaveCount(0);
  await page.screenshot({ path: "data/e2e/shots/shortcut.png", fullPage: true });
  await page.getByRole("button", { name: "Make my link" }).tap();
  expect(await shown()).toMatch(/^http:\/\/localhost:3200\/api\/shortcut#[\w-]{43}$/);
  await page.getByRole("button", { name: "Copy" }).tap();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await page.screenshot({ path: "data/e2e/shots/shortcut-link.png", fullPage: true });
  await expect(page.getByRole("link", { name: "Get the Shortcut" })).toHaveAttribute("href", INSTALL_LINK);
  await expect(page.getByRole("link", { name: "Nothing opens? Use Apple’s page" })).toHaveAttribute("href", APPLES_PAGE);
  // Only its hash is kept.
  const [kept] = await sql<{ h: string }>(`select key_hash h from upload_keys k join "user" u on u.id = k.user_id where u.email = $1`, [EMAIL]);
  expect(kept!.h).toMatch(/^[0-9a-f]{64}$/);
});

test("what her Shortcut sends becomes her receipts", async () => {
  expect(await send(null)).toEqual({ status: 200, ok: true });
  // Shared from Photos, a picture comes in the iPhone's own format (tests/images.test.ts).
  const [a, b, c] = [await send(await photo(), "Photo.jpg"), await send(await pdf(), "Invoice.pdf"), await send(readFileSync("tests/fixtures/sideways.heic"))];
  expect([a.status, b.status, c.status]).toEqual([201, 201, 201]);
  const rows = await sql<{ id: string; source: string; visibility: string; email: string }>(`select r.id, r.source, r.visibility, u.email from receipts r join "user" u on u.id = r.uploaded_by_id and u.id = r.owner_id where r.id = any($1)`, [[a.added, b.added, c.added]]);
  expect(rows).toHaveLength(3);
  for (const r of rows) expect(r).toMatchObject({ source: "shortcut", visibility: "household", email: EMAIL });
  expect(await sql(`select mime, width, height from receipt_files where receipt_id = $1`, [c.added])).toEqual([{ mime: "image/heic", width: 600, height: 800 }]);
  await page.goto(`/receipts/${a.added}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goto("/settings/shortcut");
  await expect(page.getByText("Not yet")).toHaveCount(0);
  await expect(page.getByText(/^Last used/)).toBeVisible();
});

test("what isn't a receipt is turned away, in words she can use", async () => {
  const same = await photo();
  expect((await send(same)).status).toBe(201);
  expect(await send(same)).toEqual({ status: 409, problem: "You already have that one." });
  expect(await send(Buffer.from("<html>An order</html>"), "Order.html")).toEqual({ status: 415, problem: "That isn’t a photo or a PDF. To add a web page, share it as a PDF." });
  expect((await send((await photo()).subarray(0, 200), "broken.jpg")).problem).toContain("couldn't be opened");
  const [{ id }] = (await sql<{ id: string }>(`select id from "user" where email = $1`, [EMAIL])) as [{ id: string }];
  await sql(`insert into receipts (source, uploaded_by_id, owner_id, visibility, status, deleted_at) select 'shortcut', $1, $1, 'private', 'filed', now() from generate_series(1, 100)`, [id]);
  expect((await send(await photo())).status).toBe(429);
  await sql(`delete from receipts where uploaded_by_id = $1 and deleted_at is not null`, [id]);
  expect((await send(await photo())).status).toBe(201);
});

test("the link opens nothing but that", async ({ browser }) => {
  for (const as of ["", "nonsense", link.replace(/.$/, (c) => (c === "A" ? "B" : "A"))]) expect((await send(await photo(), "a.jpg", as)).status, as).toBe(401);
  const headers = { authorization: `Bearer ${link}`, "content-type": "application/json" };
  for (const [path, method] of [["/api/receipts", "POST"], ["/api/exports/csv", "GET"], ["/api/push", "POST"]] as const) expect([401, 403], path).toContain((await fetch(`http://localhost:3200${path}`, { method, headers })).status);
  const res = await fetch("http://localhost:3200/receipts", { headers, redirect: "manual" });
  expect([res.status, res.headers.get("location")]).toEqual([307, expect.stringContaining("/login")]);
  // Signed in isn't enough here: another website could ride along on that.
  const signedIn = await page.request.post("/api/shortcut", { multipart: { file: { name: "a.jpg", mimeType: "image/jpeg", buffer: await photo() } } });
  expect(signedIn.status()).toBe(401);
  // The file to sign is for anyone: there's nothing of theirs in it.
  const stranger = await browser.newContext({ baseURL: "http://localhost:3200", storageState: { cookies: [], origins: [] } });
  const file = await stranger.request.get("/shortcut/unsigned.shortcut");
  expect(file.status()).toBe(200);
  expect(await file.body()).toEqual(readFileSync("public/shortcut/unsigned.shortcut"));
  await stranger.close();
});

test("a new link replaces the old one, and it can be turned off", async () => {
  await page.goto("/settings/shortcut");
  await expect(page.getByText("so the Shortcut on your iPhone has to be set up again")).toBeVisible();
  const old = link;
  await page.getByRole("button", { name: "Make a new link" }).tap();
  expect(await shown()).not.toBe(old);
  expect(await send(null, "", old)).toMatchObject({ status: 401, problem: expect.stringContaining("replaced or turned off") });
  expect((await send(null)).status).toBe(200);

  await page.getByRole("button", { name: "Turn it off" }).tap();
  await page.getByRole("button", { name: "Keep it" }).tap();
  expect((await send(null)).status).toBe(200);
  await page.getByRole("button", { name: "Turn it off" }).tap();
  await page.screenshot({ path: "data/e2e/shots/shortcut-off.png", fullPage: true });
  await page.getByRole("button", { name: "Turn off" }).tap();
  await expect(page.getByText("Your link is turned off")).toBeVisible();
  expect((await send(null)).status).toBe(401);
});

test("it stops with their account, and isn't offered to someone who can't add", async ({ page: admin }) => {
  await page.goto("/settings/shortcut");
  await page.getByRole("button", { name: "Make my link" }).tap();
  await shown();
  await sql(`update "user" set role = 'viewer' where email = $1`, [EMAIL]);
  expect((await send(null)).status).toBe(401);
  await page.goto("/settings");
  await expect(page.getByRole("link", { name: "Notifications" })).toBeVisible();
  await expect(page.getByRole("link", { name: "iPhone Shortcut" })).toHaveCount(0);
  await sql(`update "user" set role = 'member' where email = $1`, [EMAIL]);
  expect((await send(null)).status).toBe(200);

  // On an Android phone or a PC there's nothing to do with it.
  await admin.goto("/settings");
  await expect(admin.getByRole("link", { name: "Notifications" })).toBeVisible();
  await expect(admin.getByRole("link", { name: "iPhone Shortcut" })).toHaveCount(0);
  await admin.goto("/settings/household");
  await admin.getByRole("button", { name: /Imani Cole/ }).tap();
  await admin.getByRole("button", { name: "Disable Imani's account" }).tap();
  await expect(admin.getByText("Imani can't sign in now")).toBeVisible();
  expect((await send(null)).status).toBe(401);
  // Letting them back in doesn't bring it back.
  await admin.getByRole("button", { name: "Undo" }).tap();
  await expect.poll(async () => (await sql(`select 1 from "user" where email = $1 and not disabled`, [EMAIL])).length).toBe(1);
  expect((await send(null)).status).toBe(401);
});
