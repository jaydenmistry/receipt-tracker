import type { BrowserContext, Page } from "playwright/test";
import { added, expect, joinAs, sheet, sql, test, toast } from "./helpers";

test.describe.configure({ mode: "serial" });

const PHOTO = "tests/fixtures/grocery.jpg";
const shot = (page: Page, name: string) => page.waitForTimeout(400).then(() => page.screenshot({ path: `data/e2e/shots/${name}.png` }));
const two = JSON.stringify([
  [[0.05, 0.05], [0.45, 0.05], [0.45, 0.9], [0.05, 0.9]],
  [[0.95, 0.9], [0.55, 0.9], [0.55, 0.05], [0.95, 0.05]],
]);
const filed = (id: string) => sql<{ n: number; w: number; note: string }>("select count(*)::int n, min(f.width) w, min(r.notes) note from receipts r join receipt_files f on f.receipt_id = r.id where r.deleted_at is null and r.id = any((select receipt_ids from photo_splits where id = $1)::uuid[])", [id]);

let context: BrowserContext;
let page: Page;

/** Remy keeps everything private: receipts come and go here, and would do so in other tests' lists. */
test.beforeAll(async ({ browser }) => {
  ({ context, page } = await joinAs(browser, "Remy Stone", "remy@example.com", "203.0.113.140"));
});
test.beforeEach(() => page.goto("/scan").then(() => page.evaluate(() => localStorage.clear())));
test.afterAll(() => context.close());

test("one photo, several receipts: outline, fix, save", async () => {
  await page.goto("/scan");
  await page.locator("input[capture]").first().setInputFiles(PHOTO);
  await sheet(page).getByRole("switch", { name: /Several receipts in this photo/ }).tap();
  await sheet(page).getByLabel("Note").fill("Road trip");
  await sheet(page).getByRole("switch", { name: "Private" }).check();
  await sheet(page).getByRole("button", { name: "Find the receipts" }).tap();
  await expect(page).toHaveURL(/\/scan\/split\//);
  const id = page.url().split("/").at(-1)!;
  await expect(page.getByText("Looking for receipts…")).toBeVisible();

  // Leaving and coming back carries on.
  await page.goto("/scan");
  await page.getByRole("link", { name: /Looking for receipts/ }).tap();
  // What the worker does; it isn't running here.
  await sql("update photo_splits set status = 'ready', found = $2 where id = $1", [id, two]);
  await expect(page.getByRole("heading", { name: "2 receipts" })).toBeVisible();
  await shot(page, "split-found");
  // Saving them is in reach without scrolling.
  const saveAll = (await page.getByRole("button", { name: "Save 2 receipts" }).boundingBox())!;
  expect(saveAll.y + saveAll.height).toBeLessThanOrEqual((await page.getByRole("navigation", { name: "Main" }).boundingBox())!.y);

  await page.getByRole("button", { name: "Missed one" }).tap();
  await expect(sheet(page).getByRole("heading", { name: "Outline a receipt" })).toBeVisible();
  const corner = sheet(page).getByRole("button", { name: /^Top left corner/ });
  const was = (await corner.boundingBox())!;
  for (let i = 0; i < 5; i++) await corner.press("ArrowLeft");
  expect((await corner.boundingBox())!.x).toBeLessThan(was.x - 5);
  await shot(page, "split-fix");
  await sheet(page).getByRole("button", { name: "Done" }).tap();
  await expect(page.getByRole("heading", { name: "3 receipts" })).toBeVisible();
  await page.getByRole("button", { name: "Fix receipt 3" }).tap();
  await sheet(page).getByRole("button", { name: "Remove" }).tap();
  await expect(page.getByRole("heading", { name: "2 receipts" })).toBeVisible();

  await page.getByRole("button", { name: "Save 2 receipts" }).tap();
  await expect(toast(page)).toContainText("Saved 2 receipts");
  await expect(page.getByRole("link", { name: /Reading receipt/ })).toHaveCount(2);
  await expect(page.getByText("Photos to finish")).toHaveCount(0);
  expect((await filed(id))[0]).toMatchObject({ n: 2, note: "Road trip" });
  await sql("delete from receipts where notes = 'Road trip'");
});

test("one that came out badly is photographed by itself", async () => {
  await page.goto("/scan");
  await page.locator("input[capture]").first().setInputFiles({ name: "pile.jpg", mimeType: "image/jpeg", buffer: await pile(3) });
  await sheet(page).getByRole("switch", { name: /Several receipts/ }).tap();
  await sheet(page).getByLabel("Note").fill("Retake trip");
  await sheet(page).getByRole("switch", { name: "Private" }).check();
  await sheet(page).getByRole("button", { name: "Find the receipts" }).tap();
  await expect(page.getByText("Looking for receipts…")).toBeVisible();
  const id = page.url().split("/").at(-1)!;
  await sql("update photo_splits set status = 'ready', found = $2, details = $3 where id = $1", [id, two, JSON.stringify([{ problem: null, retake: null }, { problem: "blurry", retake: null }])]);
  await expect(page.getByText("1 may be hard to read.")).toBeVisible();
  await shot(page, "split-hint");
  await page.getByRole("button", { name: "Fix receipt 2, blurry" }).tap();
  await expect(sheet(page).getByText("This one looks blurry.")).toBeVisible();
  await shot(page, "split-hint-sheet");
  const better = await pile(4);
  await sheet(page).locator("input[type=file]").setInputFiles({ name: "better.jpg", mimeType: "image/jpeg", buffer: better });
  await expect(sheet(page).getByAltText("The new photo of receipt 2")).toBeVisible();
  await shot(page, "split-retaken");
  await sheet(page).getByRole("button", { name: "Done" }).tap();
  await expect(page.getByText("may be hard to read")).toHaveCount(0);

  // It's kept if they leave before saving.
  await page.reload();
  await expect(page.getByRole("button", { name: "Fix receipt 2, new photo" })).toBeVisible();
  await page.getByRole("button", { name: "Save 2 receipts" }).tap();
  await expect(toast(page)).toContainText("Saved 2 receipts");
  const { createHash } = await import("node:crypto");
  const shas = await sql<{ sha: string }>("select f.sha256 sha from receipt_files f where f.receipt_id = any((select receipt_ids from photo_splits where id = $1)::uuid[])", [id]);
  expect(shas).toHaveLength(2);
  expect(shas.map((x) => x.sha)).toContain(createHash("sha256").update(better).digest("hex"));
  await sql("delete from receipts where notes = 'Retake trip'");
});

test("when the photo couldn't be looked at, it can try again", async () => {
  const upload = async (note: string) => {
    await page.goto("/scan");
    await page.locator("input[capture]").first().setInputFiles(PHOTO);
    // Already on the second time: what this device usually takes is remembered.
    await expect(sheet(page).getByRole("switch", { name: /Several receipts/ })).toBeChecked({ checked: note === "Second go" });
    await sheet(page).getByRole("switch", { name: /Several receipts/ }).check();
    await sheet(page).getByLabel("Note").fill(note);
    await sheet(page).getByRole("switch", { name: "Private" }).check();
  await sheet(page).getByRole("button", { name: "Find the receipts" }).tap();
    await expect(page.getByText("Looking for receipts…")).toBeVisible();
    return page.url().split("/").at(-1)!;
  };
  const id = await upload("First go");
  const looks = async () => (await sql<{ n: number }>("select count(*)::int n from jobs where type = 'find' and payload->>'splitId' = $1", [id]))[0]!.n;
  const fail = (problem: string) => sql("update photo_splits set status = 'ready', problem = $2 where id = $1", [id, problem]);
  expect(await looks()).toBe(1);

  await fail("login");
  await expect(page.getByText(/because of a problem on the server/)).toBeVisible();
  await shot(page, "split-login");
  await page.getByRole("button", { name: "Try again" }).tap();
  await expect(page.getByText("Looking for receipts…")).toBeVisible();
  expect(await looks()).toBe(2);

  // Not once they've started on it themselves: that would throw their outlines away.
  await fail("failed");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.getByRole("button", { name: "Outline one" }).tap();
  await sheet(page).getByRole("button", { name: "Done" }).tap();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);

  // The same photo sent again is another go, with what was chosen this time.
  expect(await upload("Second go")).toBe(id);
  expect(await looks()).toBe(3);
  expect((await sql<{ note: string }>("select options->>'note' note from photo_splits where id = $1", [id]))[0]!.note).toBe("Second go");
  await sql("delete from photo_splits where id = $1", [id]);
});

test("throwing the photo away saves nothing", async () => {
  await page.goto("/scan");
  await page.locator("input[capture]").first().setInputFiles(PHOTO);
  await sheet(page).getByRole("switch", { name: /Several receipts/ }).tap();
  await sheet(page).getByRole("switch", { name: "Private" }).check();
  await sheet(page).getByRole("button", { name: "Find the receipts" }).tap();
  await page.getByRole("button", { name: "Outline them myself" }).tap();
  await expect(page.getByRole("button", { name: "Outline one" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Save/ })).toBeDisabled();
  await page.getByRole("button", { name: "Throw this photo away" }).tap();
  await sheet(page).getByRole("button", { name: "Throw away" }).tap();
  await expect(toast(page)).toContainText("Photo thrown away");
  await expect(page).toHaveURL(/\/scan$/);
  expect(await sql("select 1 from photo_splits where status <> 'done'")).toEqual([]);
});

test("several receipts saved as one can still be separated", async () => {
  await page.goto("/scan");
  await page.locator("input[capture]").first().setInputFiles({ name: "pile.jpg", mimeType: "image/jpeg", buffer: await pile() });
  await sheet(page).getByRole("switch", { name: "Private" }).check();
  await sheet(page).getByRole("button", { name: "Save receipt" }).tap();
  await added(page);
  const [r] = await sql<{ id: string }>("update receipts set status = 'needs_review', merchant_name = 'Pile Mart', total_cents = 100, purchase_date = '2026-06-02', review_reasons = array['several_receipts', 'low_confidence'] where id = (select id from receipts where status = 'processing' and uploaded_by_id = (select id from \"user\" where email = 'remy@example.com') order by created_at desc limit 1) returning id");
  await page.goto(`/review?id=${r!.id}`);
  await expect(page.getByRole("heading", { name: "Are there several receipts in this photo?" })).toBeVisible();
  await shot(page, "question-several");
  await page.getByRole("button", { name: "Yes, separate them" }).tap();
  await expect(page).toHaveURL(/\/scan\/split\//);
  const id = page.url().split("/").at(-1)!;
  await sql("update photo_splits set status = 'ready', found = $2 where id = $1", [id, two]);
  await page.getByRole("button", { name: "Save 2 receipts" }).tap();
  await expect(toast(page)).toContainText("Saved 2 receipts");
  expect((await filed(id))[0]!.n).toBe(2);
  expect((await sql<{ gone: boolean }>("select deleted_at is not null gone from receipts where id = $1", [r!.id]))[0]!.gone).toBe(true);
  await sql("delete from receipts where id = $1 or id = any((select receipt_ids from photo_splits where id = $2)::uuid[])", [r!.id, id]);
});

/** A different picture from the one the other tests use, so it isn't a copy of it. */
async function pile(turn = 0) {
  const { default: sharp } = await import("sharp");
  // As big as a phone takes it, so its halves aren't too small to read.
  return sharp(PHOTO).rotate(turn).flop().resize({ width: 2400 }).jpeg().toBuffer();
}
