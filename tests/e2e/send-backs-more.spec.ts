import type { BrowserContext, Page } from "playwright/test";
import { ORIGIN } from "./env.mjs";
import { expect, joinAs, sheet, sql, test, toast } from "./helpers";
import { forgetReturns, iso, lastReceipt, returnRow, shot, slipPhoto, startWorker, tillPhoto, typedReturn } from "./kit";

test.describe.configure({ mode: "serial" });

const GRETA = "greta@example.com";
let worker: ReturnType<typeof startWorker>;
let context: BrowserContext;
let page: Page;
let other: { context: BrowserContext; page: Page };

/** Greta, and Otis who lives there too. */
test.beforeAll(async ({ browser }) => {
  worker = startWorker();
  [{ context, page }, other] = await Promise.all([joinAs(browser, "Greta Hale", GRETA, "203.0.113.207"), joinAs(browser, "Otis Hale", "otis@example.com", "203.0.113.206")]);
});
test.afterAll(async () => {
  worker.stop();
  await forgetReturns(GRETA);
  await context.close();
  await other.context.close();
});

test("a drop-off receipt that could be for any of them asks which", async () => {
  const [shoes, kettle] = [await typedReturn(GRETA, "Running shoes", { sendBy: 9 }), await typedReturn(GRETA, "Blue kettle", { sendBy: 12 })];
  await page.goto("/returns");
  await page.getByRole("button", { name: "Add", exact: true }).tap();
  await sheet(page).locator("input[type=file]").last().setInputFiles(await tillPhoto("3"));
  await sheet(page).getByText("Private", { exact: true }).tap();
  await sheet(page).getByRole("button", { name: "Save slip" }).tap();
  await expect(page.getByText("Reading receipt…").first()).toBeVisible();
  const id = await lastReceipt(GRETA);
  await worker.run("paper", id, { kind: "drop_off", store: "UPS Store", place: "UPS Store", tracking_number: "1Z 999 AA1" });
  await page.goto("/");
  await page.getByRole("link", { name: /Which return is this receipt for\?/ }).tap();
  await expect(page).toHaveURL(new RegExp(id));
  await page.getByText("Running shoes").tap();
  await shot(page, "return-which");
  await page.getByRole("button", { name: "Save" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Running shoes" })).toBeVisible();
  await expect(toast(page)).not.toContainText("No connection");
  await expect(page.getByRole("button", { name: /Tracking number/ })).toContainText("1Z 999 AA1");
  expect(await returnRow(shoes)).toMatchObject({ dropped_on: await iso(0), files: ["drop_off"] });
  expect((await returnRow(kettle)).dropped_on).toBeNull();
  // What it was added as leads to where it went.
  await page.goto(`/receipts/${id}`);
  await expect(page).toHaveURL(new RegExp(shoes));

  await page.goto(`/returns/${kettle}`);
  await page.getByRole("button", { name: "We’re keeping it" }).tap();
  await expect(toast(page)).toContainText("Kept");
  await expect(page.getByText("Kept after all")).toBeVisible();
});

test("a photo that isn't a receipt can be a slip, and a slip a receipt", async () => {
  const up = await context.request.post("/api/receipts", { headers: { origin: ORIGIN }, multipart: { files: await slipPhoto("some paper"), visibility: "private" } });
  const id = ((await up.json()) as { receipts: { id: string }[] }).receipts[0]!.id;
  await sql("update receipts set status = 'needs_review', review_reasons = '{not_a_receipt}' where id = $1", [id]);
  await page.goto(`/review?id=${id}`);
  await expect(page.getByRole("heading", { name: "Is this a receipt?" })).toBeVisible();
  await shot(page, "question-receipt");
  await page.getByRole("button", { name: "It’s about a return" }).tap();
  await expect(page).toHaveURL(new RegExp(`/returns/${id}`));
  await page.getByRole("button", { name: "Edit details" }).tap();
  await sheet(page).getByLabel("What is it?").fill("Garden hose");
  await sheet(page).getByLabel("Goes back to").fill("Lark Outfitters");
  await sheet(page).getByLabel("Last day").fill(await iso(-2));
  await shot(page, "return-edit", false);
  await sheet(page).getByRole("button", { name: "Save" }).tap();
  await expect(page.getByRole("heading", { name: "Did it go back?" })).toBeVisible();
  await shot(page, "return-overdue");
  await page.getByRole("button", { name: "It’s a receipt, not a return" }).tap();
  await expect(page).toHaveURL(new RegExp(`/receipts/${id}`));
  await expect(page.getByText("We’re reading this receipt.")).toBeVisible();
  await expect(toast(page)).not.toContainText("No connection"); // going to another page isn't a problem
  expect(await sql("select 1 from jobs where type = 'extract' and payload->>'receiptId' = $1 and payload->>'asReceipt' = 'true'", [id])).toHaveLength(1);
});

test("each reminder is sent once", async () => {
  const id = await typedReturn(GRETA, "Alarm clock", { sendBy: 6 });
  const sent = async () => (await sql<{ about: string }>("select payload->>'about' about from jobs where type = 'notify' and payload->>'sendBackId' = $1 order by id", [id])).map((x) => x.about);
  await worker.run("reminders");
  await worker.run("reminders");
  expect(await sent()).toEqual(["send"]);
  await sql("update send_backs set dropped_on = current_date - 14 where id = $1", [id]);
  await worker.run("reminders");
  await sql("update send_backs set dropped_on = current_date - 30 where id = $1", [id]);
  await worker.run("reminders");
  await worker.run("reminders");
  expect(await sent()).toEqual(["send", "ask", "late"]);
  await sql("delete from send_backs where id = $1", [id]);
});

test("a private one is only hers; shared, anyone at home can finish it", async () => {
  const up = await context.request.post("/api/receipts", { headers: { origin: ORIGIN }, multipart: { files: await slipPhoto("500600"), visibility: "private", slip: "1" } });
  const pad = ((await up.json()) as { receipts: { id: string }[] }).receipts[0]!.id;
  await worker.run("paper", pad, { store: "Amazon", items: [{ name: "Kitchen scale", printed: null, quantity: 1 }], return_number: "500600" });
  const [photo] = await sql<{ id: string }>("select id from send_back_files where send_back_id = $1 limit 1", [pad]);
  const status = async (path: string) => (await other.page.request.get(path)).status();
  for (const path of [`/returns/${pad}`, `/api/files/${photo!.id}/thumb`, `/api/returns/${pad}/proof`]) expect(await status(path), path).toBe(404);
  await page.goto(`/returns/${pad}`);
  await page.getByRole("switch", { name: "Private" }).tap();
  await expect.poll(() => status(`/api/files/${photo!.id}/thumb`)).toBe(200);
  await other.page.goto(`/returns/${pad}`);
  await expect(other.page.getByText("by Greta").first()).toBeVisible();
  await expect(other.page.getByRole("switch", { name: "Private" })).toHaveCount(0); // only hers to change

  await other.page.getByRole("button", { name: "Delete return" }).tap();
  await expect(other.page).toHaveURL(/\/returns$/);
  await expect(toast(other.page)).toContainText("Deleted Kitchen scale");
  await toast(other.page).getByRole("button", { name: "Undo" }).tap();
  await expect(other.page.getByRole("link", { name: /Kitchen scale/ })).toBeVisible();
  await sql("update send_backs set visibility = 'private' where id = $1", [pad]);
});
