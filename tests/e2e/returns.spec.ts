import type { BrowserContext, Page } from "playwright/test";
import pg from "pg";
import sharp from "sharp";
import { e2eEnv, ORIGIN } from "./env.mjs";
import { added, expect, joinAs, sheet, sql, swipe, test, toast } from "./helpers";

test.describe.configure({ mode: "serial" });

const shot = (page: Page, name: string, fullPage = true) => page.waitForTimeout(400).then(() => page.screenshot({ path: `data/e2e/shots/${name}.png`, fullPage }));
const photo = (r: number) => sharp({ create: { width: 600, height: 900, channels: 3, background: { r, g: 200, b: 180 } } }).jpeg().toBuffer();

let context: BrowserContext;
let page: Page;

/** Juno, who nobody else's test uses. Everything of hers is private, so it isn't in theirs. */
test.beforeAll(async ({ browser }) => {
  ({ context, page } = await joinAs(browser, "Juno Park", "juno@example.com", "203.0.113.130"));
  await sql(`insert into contacts (name, color, household, added_by_id) select 'Hazel Park', '#0f766e', false, id from "user" where email = 'juno@example.com'`);
});
test.afterAll(async () => {
  await sql(`delete from receipts where uploaded_by_id = (select id from "user" where email = 'juno@example.com')`);
  await context.close();
});

type Line = [description: string, cents: number, returned?: boolean];
async function receipt(store: string, daysAgo: number, total: number, lines: Line[], over: { status?: string; reasons?: string[] } = {}) {
  const [m] = await sql<{ id: string }>("insert into merchants (key, name) values ($1, $2) on conflict (key) do update set name = $2 returning id", [store.toLowerCase().replace(/\W/g, ""), store]);
  const [r] = await sql<{ id: string }>(
    `insert into receipts (status, visibility, owner_id, uploaded_by_id, merchant_id, merchant_name, purchase_date, total_cents, review_reasons, category_id)
     select $5, 'private', id, id, $1, $2, current_date - $3::int, $4, $6, (select id from categories where slug = 'household' or parent_id is null order by slug = 'household' desc limit 1) from "user" where email = 'juno@example.com' returning id`,
    [m!.id, store, daysAgo, total, over.status ?? "filed", over.reasons ?? []],
  );
  const ids = [];
  for (const [i, [description, cents, returned]] of lines.entries()) ids.push((await sql<{ id: string }>("insert into line_items (receipt_id, position, description, total_cents, returned) values ($1, $2, $3, $4, $5) returning id", [r!.id, i, description, cents, returned ?? false]))[0]!.id);
  return { id: r!.id, lines: ids };
}
/** Gives a made-up receipt a photo: one that's uploaded like any other, then moved over. */
async function withPhoto(id: string, shade: number) {
  const res = await context.request.post("/api/receipts", { headers: { origin: ORIGIN }, multipart: { files: { name: "p.jpg", mimeType: "image/jpeg", buffer: await photo(shade) }, visibility: "private" } });
  const made = ((await res.json()) as { receipts: { id: string }[] }).receipts[0]!.id;
  const [f] = await sql<{ id: string }>("update receipt_files set receipt_id = $1 where receipt_id = $2 returning id", [id, made]);
  await sql("delete from receipts where id = $1", [made]);
  return f!.id;
}
const unsure = { status: "needs_review", reasons: ["low_confidence"] };
const state = async (id: string) => (await sql<{ status: string; reasons: string[]; of: string | null }>("select status, review_reasons reasons, return_of_id of from receipts where id = $1", [id]))[0]!;

test("a return finds its purchase, and the money goes back to whoever it was for", async () => {
  const bought = await receipt("Juniper Goods", 20, 3209, [["TOASTER 2 SLICE", 2488], ["DISH TOWELS", 497]]);
  await sql(`update receipts set split_mode = 'even', split_at = now(), paid_by_id = owner_id where id = $1`, [bought.id]);
  await sql(`insert into receipt_shares (receipt_id, contact_id, position) select $1, id, 0 from contacts where name = 'Hazel Park'`, [bought.id]);
  await sql(`insert into warranties (receipt_id, line_item_id, item_name, return_by) values ($1, $2, 'Toaster', current_date + 5)`, [bought.id, bought.lines[0]]);
  await page.goto("/returns");
  const open = page.locator("section", { has: page.getByRole("heading", { name: "You can still return" }) }).getByText("Toaster");
  await expect(open).toBeVisible();

  const back = await receipt("Juniper Goods", 2, -2675, [["TOASTER 2 SLICE", -2488, true]], unsure);
  await page.goto(`/review?id=${back.id}`);
  await expect(page.getByRole("heading", { name: "Is the total -$26.75?" })).toBeVisible();
  await page.getByRole("button", { name: "Yes", exact: true }).tap();
  await expect(toast(page)).toContainText("Filed Juniper Goods");
  expect(await state(back.id)).toMatchObject({ status: "filed", of: bought.id });

  await page.goto(`/receipts/${back.id}`);
  await expect(page.getByText("Refund", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^For/ })).toContainText("Hazel Park");
  await shot(page, "return-page");
  await page.locator("section", { has: page.getByRole("heading", { name: "Returned from" }) }).getByRole("link", { name: /Juniper Goods/ }).tap();
  await expect(page).toHaveURL(new RegExp(bought.id));
  await expect(page.locator("section", { has: page.getByRole("heading", { name: "Returned", exact: true }) })).toContainText("$26.75 back");
  await expect(page.locator("#g-items").locator("..").getByText("Returned")).toHaveCount(1);
  await shot(page, "returned-purchase");

  await page.goto("/returns");
  await expect(page.locator("section", { has: page.getByRole("heading", { name: "Done", exact: true }) })).toContainText("Toaster");
  await expect(open).toHaveCount(0);
  await page.goto("/payback");
  await expect(page.getByRole("link", { name: /Hazel owes you/ })).toContainText("$5.34");
  await page.goto("/receipts");
  await expect(page.getByText("Part returned")).toBeVisible();
  await shot(page, "return-list", false);
});

test("asks when it could be from either, takes it back, and a missing original is fine", async () => {
  const old = await receipt("Juniper Depot", 40, 1284, [["GLASS JAR", 1200]]);
  const recent = await receipt("Juniper Depot", 10, 1284, [["GLASS JAR", 1200]]);
  const back = await receipt("Juniper Depot", 1, -1284, [["GLASS JAR", -1200, true]], unsure);
  await page.goto(`/review?id=${back.id}`);
  await page.getByRole("button", { name: "Yes", exact: true }).tap();
  await expect(page.getByRole("heading", { name: "Which purchase is this return from?" })).toBeVisible();
  await shot(page, "question-purchase");
  await page.getByRole("button", { name: /\$12\.84 GLASS JAR/ }).first().tap();
  await expect(toast(page)).toContainText("Filed");
  expect(await state(back.id)).toMatchObject({ status: "filed", reasons: [], of: recent.id });

  await toast(page).getByRole("button", { name: "Undo" }).last().tap();
  await expect(page.getByRole("heading", { name: "Which purchase is this return from?" })).toBeVisible();
  expect(await state(back.id)).toMatchObject({ status: "needs_review", reasons: ["which_purchase"], of: null });
  await page.getByRole("button", { name: "I don’t have that receipt" }).tap();
  await expect(toast(page)).toContainText("Filed");
  expect(await state(back.id)).toMatchObject({ status: "filed", of: null });

  await page.goto(`/receipts/${back.id}`);
  await expect(page.getByText("The original receipt isn’t here")).toBeVisible();
  await page.getByRole("button", { name: "Pick the purchase" }).tap();
  await sheet(page).getByRole("searchbox").fill("nothing like it");
  await expect(sheet(page).getByText("Nothing matches.")).toBeVisible();
  await sheet(page).getByRole("button", { name: "Clear the search" }).tap();
  await expect(sheet(page).getByRole("searchbox")).toHaveValue("");
  await sheet(page).getByRole("searchbox").fill("jar");
  await expect(sheet(page).getByRole("button", { name: /Juniper Depot/ })).toHaveCount(2);
  await shot(page, "return-pick", false);
  await sheet(page).getByRole("button", { name: /Juniper Depot/ }).last().tap();
  await expect(toast(page)).toContainText("Matched to that purchase");
  expect((await state(back.id)).of).toBe(old.id);
  await page.getByRole("button", { name: "It isn’t from this one" }).tap();
  await expect(page.getByText("The original receipt isn’t here")).toBeVisible();
  await toast(page).getByRole("button", { name: "Undo" }).last().tap();
  await expect(page.getByRole("button", { name: "It isn’t from this one" })).toBeVisible();
  expect((await state(back.id)).of).toBe(old.id);
});

test("an answer given while returns are gone over isn't undone", async () => {
  const older = await receipt("Juniper Books", 30, 1999, [["BLUE NOTEBOOK", 1850]]);
  await receipt("Juniper Books", 9, 1999, [["BLUE NOTEBOOK", 1850]]);
  const back = await receipt("Juniper Books", 1, -1999, [["BLUE NOTEBOOK", -1850, true]], unsure);
  // Someone says the total is right. It's half saved when another change has all the returns looked at.
  const answering = new pg.Client({ connectionString: e2eEnv.DATABASE_URL });
  await answering.connect();
  await answering.query("begin");
  await answering.query("update receipts set review_reasons = '{}', status = 'filed' where id = $1", [back.id]);
  await page.goto(`/receipts/${older.id}`);
  await page.getByRole("button", { name: "Edit", exact: true }).tap();
  await page.getByLabel("Notes").fill("For school");
  await page.getByRole("button", { name: "Done" }).first().tap();
  await expect.poll(async () => (await sql<{ n: number }>("select count(*)::int n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'"))[0]!.n).toBeGreaterThan(0);
  await answering.query("commit");
  await answering.end();
  // Its own question came up, and the answered one stayed answered.
  await expect.poll(async () => (await state(back.id)).reasons).toEqual(["which_purchase"]);
  expect((await state(back.id)).status).toBe("needs_review");
  await sql("delete from receipts where merchant_name = 'Juniper Books'");
});

test("every receipt can be looked at full screen before saying which one it is", async () => {
  const old = await receipt("Juniper Lamps", 40, 4284, [["BRASS LAMP", 3999]]);
  const recent = await receipt("Juniper Lamps", 10, 4284, [["BRASS LAMP", 3999]]);
  const back = await receipt("Juniper Lamps", 1, -4284, [["BRASS LAMP", -3999, true]], { status: "needs_review", reasons: ["which_purchase"] });
  const [returned, later, earlier] = [await withPhoto(back.id, 61), await withPhoto(recent.id, 62), await withPhoto(old.id, 63)];
  await page.goto(`/review?id=${back.id}`);
  await expect(page.getByRole("heading", { name: "Which purchase is this return from?" })).toBeVisible();
  await shot(page, "question-purchase-photos");

  // The second one: it opens, says which it is, and the others are a swipe away.
  const viewer = page.getByRole("dialog", { name: /^Receipt photo/ });
  await page.getByRole("button", { name: /^Enlarge the receipt from/ }).last().tap();
  await expect(viewer.locator("img")).toHaveAttribute("src", `/api/files/${earlier}/display`);
  await expect(viewer).toContainText("$42.84");
  await expect(viewer).toContainText("3 of 3");
  await shot(page, "question-purchase-open", false);
  await viewer.getByRole("button", { name: "Previous photo" }).tap();
  await expect(viewer.locator("img")).toHaveAttribute("src", `/api/files/${later}/display`);
  await swipe(page, [100, 400], [330, 400]);
  await expect(viewer.locator("img")).toHaveAttribute("src", `/api/files/${returned}/display`);
  await expect(viewer).toContainText("The return");
  // Closed right after a swipe, before the next photo has settled: it stays closed.
  await swipe(page, [330, 400], [100, 400]);
  await viewer.getByRole("button", { name: "Close" }).tap();
  await expect(viewer).toHaveCount(0);
  await page.waitForTimeout(800);
  await expect(viewer).toHaveCount(0);
  // Looking isn't choosing.
  expect(await state(back.id)).toMatchObject({ status: "needs_review", of: null });

  // The same in the longer list, on top of its sheet.
  await page.getByRole("button", { name: "Another purchase" }).tap();
  await expect(sheet(page).getByRole("button", { name: /^Enlarge the receipt from Juniper Lamps/ })).toHaveCount(2);
  await shot(page, "return-pick-photos", false);
  await sheet(page).getByRole("button", { name: /^Enlarge the receipt from Juniper Lamps/ }).first().tap();
  await expect(viewer.locator("img")).toHaveAttribute("src", `/api/files/${later}/display`);
  await viewer.getByRole("button", { name: "Close" }).tap();
  await expect(viewer).toHaveCount(0);
  await expect(sheet(page).getByRole("heading", { name: "Which purchase was it?" })).toBeVisible();
  await sheet(page).getByRole("button", { name: "Close" }).tap();
  await expect(sheet(page)).toHaveCount(0);

  await page.getByRole("button", { name: /It’s this one/ }).last().tap();
  await expect(toast(page)).toContainText("Filed");
  expect((await state(back.id)).of).toBe(old.id);
});

test("an original added later is matched by itself", async () => {
  const back = await receipt("Juniper Books", 1, -1899, [["ATLAS OF RIVERS", -1899, true]]);
  await page.goto(`/receipts/${back.id}`);
  await expect(page.getByText("The original receipt isn’t here")).toBeVisible();
  const bought = await receipt("Juniper Books", 30, 1899, [["ATLAS OF RIVERS", 1899]], unsure);
  await page.goto(`/review?id=${bought.id}`);
  await page.getByRole("button", { name: "Yes", exact: true }).tap();
  await expect(toast(page)).toContainText("Filed");
  expect((await state(back.id)).of).toBe(bought.id);

  // Deleting it lets go of the return again, and bringing it back ties them.
  await page.goto(`/receipts/${bought.id}`);
  await page.getByRole("button", { name: "Delete receipt" }).tap();
  await expect(toast(page)).toContainText("deleted", { ignoreCase: true });
  await expect.poll(async () => (await state(back.id)).of).toBeNull();
  await toast(page).getByRole("button", { name: "Undo" }).last().tap();
  await expect.poll(async () => (await state(back.id)).of).toBe(bought.id);
});

test("a better photo, from the list, from Review and from the receipt", async () => {
  const files = (id: string) => sql<{ kind: string; sha: string }>("select kind, sha256 sha from receipt_files where receipt_id = $1 order by created_at", [id]);
  const unread = (id: string) => sql("update receipts set status = 'needs_review', review_reasons = '{low_confidence}', merchant_name = 'Smudge Cafe', total_cents = 900, purchase_date = '2026-06-02', extraction_source = 'claude' where id = $1", [id]);
  const jobs = async (id: string) => (await sql<{ n: number }>("select count(*)::int n from jobs where type = 'extract' and status = 'pending' and payload->>'receiptId' = $1", [id]))[0]!.n;
  await page.goto("/scan");
  await page.locator("input[capture]").first().setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: await photo(10) });
  await sheet(page).getByRole("switch", { name: "Private" }).tap();
  await sheet(page).getByRole("button", { name: "Save receipt" }).tap();
  await expect(page.getByText("Reading receipt…")).toBeVisible();
  const [r] = await sql<{ id: string }>(`select id from receipts where uploaded_by_id = (select id from "user" where email = 'juno@example.com') and status = 'processing'`);
  const id = r!.id;

  await unread(id);
  // Printed first, then on the list.
  await expect(page.locator("#g-recent").locator("..").getByText("Hard to read")).toBeVisible({ timeout: 12_000 });
  await shot(page, "added-retake", false);
  await page.getByRole("link", { name: /Smudge Cafe/ }).tap();
  await expect(page.getByRole("heading", { name: "Is the total $9.00?" })).toBeVisible();

  // Coming back shows how it stands, not that it's still being read.
  await page.goBack();
  await added(page);
  await expect(page.getByText("Smudge Cafe")).toBeVisible({ timeout: 1000 });
  await expect(page.getByText("Reading receipt…")).toHaveCount(0);

  await sql("delete from jobs where payload->>'receiptId' = $1", [id]);
  await page.locator("#g-recent").locator("..").locator("input[type=file]").setInputFiles({ name: "b.jpg", mimeType: "image/jpeg", buffer: await photo(20) });
  await expect(toast(page)).toContainText("Reading the new photo");
  await expect(page.getByText("Reading receipt…")).toBeVisible();
  expect((await files(id)).map((f) => f.kind)).toEqual(["replaced", "page"]);
  expect(await jobs(id)).toBe(1);

  await unread(id);
  await page.goto(`/review?id=${id}`);
  await shot(page, "review-retake", false);
  await page.locator("article input[type=file]").setInputFiles({ name: "c.jpg", mimeType: "image/jpeg", buffer: await photo(30) });
  await expect(toast(page)).toContainText("Reading the new photo");
  await expect(page.getByRole("heading", { name: "Is the total $9.00?" })).toHaveCount(0);
  // Not clear either: it's back in the stack.
  await unread(id);
  await expect(page.getByRole("heading", { name: "Is the total $9.00?" })).toBeVisible({ timeout: 10_000 });

  await sql("update receipts set status = 'filed', review_reasons = '{}' where id = $1", [id]);
  await page.goto(`/receipts/${id}`);
  await shot(page, "receipt-retake", false);
  await page.locator("main input[type=file]").setInputFiles({ name: "d.jpg", mimeType: "image/jpeg", buffer: await photo(40) });
  await expect(page.getByText("We’re reading this receipt.")).toBeVisible();
  expect((await files(id)).map((f) => f.kind)).toEqual(["replaced", "replaced", "replaced", "page"]);

  // Someone went over it since: their changes would go, so it says so first.
  await sql("update receipts set status = 'filed', reviewed_at = now(), reviewed_by_id = uploaded_by_id where id = $1", [id]);
  await page.goto(`/receipts/${id}`);
  await page.getByRole("button", { name: "Retake" }).tap();
  await expect(sheet(page)).toContainText("including what people changed");
  await shot(page, "receipt-retake-ask", false);
  await sheet(page).locator("input[type=file]").setInputFiles({ name: "e.jpg", mimeType: "image/jpeg", buffer: await photo(50) });
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByText("We’re reading this receipt.")).toBeVisible();
});

test("kept it, returned it, and changed their mind", async () => {
  const { id } = await receipt("Birch Audio", 10, 9900, [["OVER EAR HDPH", 9900]]);
  await sql("insert into warranties (receipt_id, item_name, return_by, warranty_until) values ($1, 'Birch earbuds', current_date + 4, current_date + 900)", [id]);
  const kept = async () => (await sql<{ status: string; settled: boolean }>("select status, return_closed_at is not null settled from warranties where receipt_id = $1", [id]))[0]!;
  await page.goto("/returns");
  const section = (name: RegExp) => page.locator("section", { has: page.getByRole("heading", { name }) });
  const open = section(/^You can still return/).getByRole("listitem").filter({ hasText: "Birch earbuds" });
  const covered = section(/^Under warranty/).getByRole("listitem").filter({ hasText: "Birch earbuds" });
  await expect(open).toContainText("4 days left");
  await shot(page, "returns-open");
  await open.getByRole("button", { name: "I returned it" }).tap();
  await expect(toast(page)).toContainText("Add the refund receipt too");
  await expect(open).toHaveCount(0);
  await expect.poll(async () => (await kept()).status).toBe("returned");
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect(open).toBeVisible();

  await open.getByRole("button", { name: "I kept it" }).tap();
  await expect(open).toHaveCount(0);
  await expect.poll(kept).toEqual({ status: "active", settled: true });
  await page.goto("/warranties");
  await expect(covered).toBeVisible();
  await expect(covered).not.toContainText("days left"); // years away: the date says enough
  await page.goto(`/receipts/${id}`);
  await expect(page.getByRole("button", { name: "I kept it" })).toHaveCount(0);
  await page.getByRole("button", { name: "Stop tracking" }).tap();
  await expect.poll(kept).toEqual({ status: "dismissed", settled: true });
  // Undone, the return stays settled.
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect.poll(kept).toEqual({ status: "active", settled: true });
  await sql("delete from receipts where id = $1", [id]);
});
