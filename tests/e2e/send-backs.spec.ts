import type { BrowserContext, Page } from "playwright/test";
import { extractText, getDocumentProxy } from "unpdf";
import { expect, joinAs, sheet, sql, test, toast } from "./helpers";
import { day, forgetReturns, iso, lastReceipt, returnRow, shot, slipPhoto, startWorker, tillPhoto } from "./kit";

test.describe.configure({ mode: "serial" });

const HEDDA = "hedda@example.com";
let worker: ReturnType<typeof startWorker>;
let context: BrowserContext;
let page: Page;

/** Hedda's returns are private, so they aren't on anybody else's Home. */
test.beforeAll(async ({ browser }) => {
  worker = startWorker();
  ({ context, page } = await joinAs(browser, "Hedda Hale", HEDDA, "203.0.113.205"));
});
test.afterAll(async () => {
  worker.stop();
  await forgetReturns(HEDDA);
  await context.close();
});

/** Money on Hedda's own card. Below zero came back. */
async function onCard(cents: number, daysAgo: number, description = "AMZN Mktp US*2B4", key = "amazon") {
  const [x] = await sql<{ id: string }>(
    `with a as (insert into bank_accounts (kind, name, visibility, added_by_id) select 'card', 'Hedda Visa', 'private', id from "user" where email = 'hedda@example.com' and not exists (select 1 from bank_accounts where name = 'Hedda Visa') returning id),
      acc as (select id from a union all select id from bank_accounts where name = 'Hedda Visa'),
      i as (insert into bank_imports (account_id, from_date, to_date, added) select id, current_date - 200, current_date, 1 from acc returning id, account_id)
      insert into bank_charges (account_id, import_id, date, description, key, amount_cents, kind, fingerprint) select account_id, id, current_date - $2::int, $3, $4, $1, case when $1 < 0 then 'refund' else 'purchase' end, gen_random_uuid()::text from i returning id`,
    [cents, daysAgo, description, key],
  );
  return x!.id;
}

let pad: string;

test("a photo of a slip lands in Returns, with its last day", async () => {
  await page.goto("/more");
  await page.getByRole("link", { name: "Returns" }).tap();
  await expect(page.getByText("Photograph the slip")).toBeVisible();
  await shot(page, "returns-empty");
  await page.getByRole("button", { name: "Add a return" }).tap();
  await shot(page, "returns-add", false);
  await sheet(page).locator("input[type=file]").last().setInputFiles(await slipPhoto("100200300400"));
  await expect(sheet(page).getByRole("heading", { name: "Return slip" })).toBeVisible();
  // Nobody is asked who it's for.
  await expect(sheet(page).getByText("Who’s it for?")).toHaveCount(0);
  await sheet(page).getByText("Private", { exact: true }).tap();
  await shot(page, "returns-slip-sheet", false);
  await sheet(page).getByRole("button", { name: "Save slip" }).tap();
  await expect(page.getByText("Reading receipt…").first()).toBeVisible();
  pad = await lastReceipt(HEDDA);
  expect(await sql("select 1 from jobs where type = 'extract' and payload->>'receiptId' = $1 and payload->>'slip' = 'true'", [pad])).toHaveLength(1);

  await worker.run("paper", pad, { store: "Amazon.com", items: [{ name: "table protector pad", printed: "ACME Heavy Duty Table Protector Pad with Flannel Backing for Dining Room", quantity: 1 }], send_by: await iso(25), place: "Kohl's", return_number: "100200300400" });
  const added = page.getByRole("link", { name: /Table protector pad/ });
  // Asked about every three seconds, and then it's printed first.
  await expect(added).toContainText(`Send it back by ${await day(25)}`, { timeout: 12_000 });
  await shot(page, "returns-added");
  await added.tap();
  await expect(page.getByRole("heading", { level: 1, name: "Table protector pad" })).toBeVisible();
  await expect(page.getByText(`At Kohl's by ${await day(25)} · 25 days left`)).toBeVisible();
  await expect(page.getByRole("button", { name: /Return number/ })).toContainText("100200300400");
  await shot(page, "return-to-drop");
  // No receipt is left behind, and its old address leads here.
  expect(await sql("select 1 from receipts where id = $1", [pad])).toHaveLength(0);
  await page.goto(`/receipts/${pad}`);
  await expect(page).toHaveURL(new RegExp(`/returns/${pad}`));

  // The same picture again is the same return.
  await page.getByRole("button", { name: "Enlarge the slip" }).tap();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await page.keyboard.press("Escape");
});

test("what should come back is typed, or picked from the card", async () => {
  await onCard(3402, 40);
  await onCard(999, 50, "LARK GROCER 12", "larkgrocer");
  await page.goto(`/returns/${pad}`);
  await page.getByRole("button", { name: /Should come back/ }).tap();
  await expect(sheet(page).getByText("Hedda Visa")).toHaveCount(1); // only what was paid to that store
  await shot(page, "return-amount", false);
  await sheet(page).getByRole("button", { name: /\$34\.02/ }).tap();
  await expect(page.getByRole("button", { name: /Should come back/ })).toContainText("$34.02");
  expect((await returnRow(pad)).expected_cents).toBe(3402);
});

test("several go to the counter together, with one receipt for it", async () => {
  await page.goto("/returns");
  await page.getByRole("button", { name: "Add", exact: true }).tap();
  await sheet(page).getByRole("button", { name: "Type it in" }).tap();
  await sheet(page).getByLabel("What is it?").fill("Desk lamp");
  await sheet(page).getByLabel("Last day").fill(await iso(3));
  await sheet(page).getByText("Private", { exact: true }).tap();
  await shot(page, "returns-type", false);
  await sheet(page).getByRole("button", { name: "Save" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Desk lamp" })).toBeVisible();
  const lamp = page.url().split("/").at(-1)!;

  await page.goto("/");
  await expect(page.getByRole("link", { name: /Table protector pad/ })).toContainText("Take it to Kohl's");
  await page.goto("/returns");
  await expect(page.getByRole("link", { name: /Desk lamp/ })).toContainText("3 days");
  await shot(page, "returns-list");
  await page.getByRole("button", { name: "I dropped some off" }).tap();
  await expect(sheet(page).getByRole("button", { name: "Photograph it" })).toBeDisabled();
  await sheet(page).getByText("Desk lamp").tap();
  await sheet(page).getByText("Table protector pad").tap();
  await shot(page, "return-drop-off", false);
  await sheet(page).locator("input[capture]").setInputFiles(await tillPhoto("1"));
  await expect(toast(page)).toContainText("2 returns dropped off");
  await expect(page.getByRole("heading", { name: "Waiting for the refund" })).toBeVisible();
  for (const id of [pad, lamp]) expect(await returnRow(id)).toMatchObject({ dropped_on: await iso(0), files: id === pad ? ["drop_off", "slip"] : ["drop_off"] });
  await shot(page, "returns-waiting");

  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect.poll(async () => (await returnRow(pad)).dropped_on).toBeNull();
  expect((await returnRow(pad)).files).toEqual(["slip"]);
  await sql("delete from send_backs where id = $1", [lamp]);
});

test("no signal at the counter: the photo waits on the phone", async () => {
  await page.goto(`/returns/${pad}`);
  await page.getByRole("button", { name: "I dropped it off" }).tap();
  await sheet(page).getByRole("button", { name: "Yesterday" }).tap();
  await context.setOffline(true);
  await sheet(page).locator("input[capture]").setInputFiles(await tillPhoto("2"));
  await expect(page.getByText("1 receipt saved on this phone. Uploads when you're back online.")).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  await shot(page, "return-no-signal", false);
  expect((await returnRow(pad)).dropped_on).toBeNull();
  await context.setOffline(false);
  await expect.poll(() => returnRow(pad)).toMatchObject({ dropped_on: await iso(-1), files: ["drop_off", "slip"] });
  await page.goto(`/returns/${pad}`);
  await expect(page.getByText("Waiting for the refund", { exact: true })).toBeVisible();
  await expect(page.getByText(`If it isn’t here by ${await day(13)}, we ask.`)).toBeVisible();
  await shot(page, "return-waiting");
  await expect(page.getByRole("link", { name: /Look on Amazon/ })).toHaveAttribute("href", /amazon\.com/);
});

test("asks after two weeks, and hands over the proof after thirty days", async () => {
  await sql("update send_backs set dropped_on = current_date - 15 where id = $1", [pad]);
  await page.goto("/");
  const banner = page.getByRole("link", { name: /Has the refund come\?/ });
  await expect(banner).toContainText("Table protector pad");
  await shot(page, "returns-home", false);
  await banner.tap();
  await expect(page.getByRole("heading", { name: "Has the refund come?" })).toBeVisible();
  await shot(page, "return-ask");
  await page.getByRole("button", { name: "Not yet" }).tap();
  await expect(page.getByRole("heading", { name: "Has the refund come?" })).toHaveCount(0);
  expect((await returnRow(pad)).quiet_until).toBe(await iso(15));
  await expect(page.getByText(`If it isn’t here by ${await day(15)}, we ask.`)).toBeVisible();

  await sql("update send_backs set dropped_on = current_date - 31, quiet_until = null where id = $1", [pad]);
  await page.goto(`/returns/${pad}`);
  await expect(page.getByRole("heading", { name: "Time to ask Amazon for it" })).toBeVisible();
  await shot(page, "return-late");
  const download = page.waitForEvent("download");
  await page.evaluate(() => Object.defineProperty(navigator, "canShare", { value: undefined }));
  await page.getByRole("button", { name: "Get your proof" }).tap();
  const got = await download;
  expect(got.suggestedFilename()).toBe("amazon-return-100200300400.pdf");
  await got.saveAs("data/e2e/shots/return-proof.pdf");
  const res = await page.request.get(`/api/returns/${pad}/proof`);
  const doc = await getDocumentProxy(new Uint8Array(await res.body()));
  const { text } = await extractText(doc, { mergePages: true });
  expect(doc.numPages).toBe(3); // the facts, the slip, the receipt from the counter
  for (const s of ["Return to Amazon", "100200300400", "ACME Heavy Duty Table Protector Pad", "$34.02", "Not received 31 days after it was handed over", "Received when it was handed over"]) expect(text).toContain(s);

  await page.getByRole("button", { name: "I’ve asked them" }).tap();
  await expect(page.getByRole("heading", { name: "Time to ask Amazon for it" })).toHaveCount(0);
  expect((await returnRow(pad)).quiet_until).toBe(await iso(7));
  await sql("update send_backs set quiet_until = current_date where id = $1", [pad]);
  await page.goto(`/returns/${pad}`);
  await expect(page.getByRole("heading", { name: "Has Amazon paid $34.02?" })).toBeVisible();
  await page.getByRole("button", { name: "It’s here" }).tap();
  await expect(toast(page)).toContainText("$34.02 is back");
  await expect(page.getByText("Refunded $34.02")).toBeVisible();
  await shot(page, "return-done");
  await toast(page).getByRole("button", { name: "Undo" }).tap();
  await expect(page.getByRole("heading", { name: "Has Amazon paid $34.02?" })).toBeVisible();
});

test("a refund on the card settles it, and the same charge again is noticed", async () => {
  const refund = await onCard(-3402, 5);
  await worker.run("rematch");
  await page.goto(`/returns/${pad}`);
  await expect(page.getByText("Refunded $34.02")).toBeVisible();
  await expect(page.getByText(`${await day(-5)}, on Hedda Visa`)).toBeVisible();
  expect(await sql("select 1 from jobs where type = 'notify' and payload->>'about' = 'refunded' and payload->>'sendBackId' = $1", [pad])).toHaveLength(1);
  // On the bank's page it's no longer missing a receipt.
  await page.goto("/bank?view=matched");
  await page.getByRole("button", { name: /Refund for Table protector pad/ }).tap();
  await expect(sheet(page).getByRole("link", { name: /Open Table protector pad/ })).toBeVisible();

  await onCard(3402, 2);
  await worker.run("rematch");
  await page.goto("/");
  await page.getByRole("link", { name: /Amazon charged \$34\.02 again/ }).tap();
  await expect(page.getByRole("heading", { name: "Amazon charged $34.02 again" })).toBeVisible();
  await shot(page, "return-again");
  await page.getByRole("button", { name: "They took it back" }).tap();
  // Waiting again, and that refund isn't taken for it a second time.
  await expect(page.getByText("Waiting for the refund", { exact: true })).toBeVisible();
  await worker.run("rematch");
  expect((await returnRow(pad)).outcome).toBeNull();
  // But it's offered: they may know better.
  await page.goto("/bank?view=missing");
  expect(await sql("select 1 from send_backs where $1 = any(not_refund_ids)", [refund])).toHaveLength(1);
});
