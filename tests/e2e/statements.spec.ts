import { readFile } from "node:fs/promises";
import { extractText, getDocumentProxy } from "unpdf";
import type { BrowserContext, Page } from "playwright/test";
import sharp from "sharp";
import { expect, joinAs, sheet, sql, test, toast } from "./helpers";

test.describe.configure({ mode: "serial" });

/** Maren's father pays back her card, statement by statement, except for what's hers. He's in the app too, and must not see that part. */
type Someone = { context: BrowserContext; page: Page };
let maren: Someone;
let egil: Someone;
let card: string;
let dinner: string;
/** The last statement closed ten days ago. */
let closed: string;
const shot = (p: Page, name: string, fullPage = false) => p.waitForTimeout(400).then(() => p.screenshot({ path: `data/e2e/shots/${name}.png`, fullPage }));
const PEOPLE = "('maren@example.com', 'egil@example.com')";

test.beforeAll(async ({ browser }) => {
  maren = await joinAs(browser, "Maren Holt", "maren@example.com", "203.0.113.202");
  egil = await joinAs(browser, "Egil Holt", "egil@example.com", "203.0.113.203");
  [{ closed }] = (await sql<{ closed: string }>("select (current_date - 10)::text closed")) as [{ closed: string }];
  [{ id: card }] = (await sql<{ id: string }>(`with u as (select id from "user" where email = 'maren@example.com')
    insert into bank_accounts (kind, name, last4s, holder_id, added_by_id, visibility) select 'card', 'Maren Visa', '{4411}', id, id, 'household' from u returning id`)) as [{ id: string }];
  await sql(`insert into bank_imports (account_id, from_date, to_date, added) values ($1, current_date - 90, current_date, 8)`, [card]);
  // Bought and posted, in days ago.
  for (const [name, bought, posted, cents, kind] of [
    ["LYNG CAFE", 15, 15, 1200, "purchase"],
    ["NORDIC AIR 4417", 19, 18, 30000, "purchase"],
    ["TRIP HOSTEL", 17, 16, 8000, "purchase"],
    ["LATE POSTER", 10, 8, 4500, "purchase"],
    ["DINNER HOUSE", 14, 13, 6000, "purchase"],
    ["SKALD BOOKS", 13, 13, -1000, "refund"],
    ["PAYMENT THANK YOU", 12, 12, -20000, "transfer"],
    ["OLDER THINGS", 50, 49, 10000, "purchase"],
  ] as const)
    await sql(
      `insert into bank_charges (account_id, import_id, date, bought, posted, description, key, amount_cents, kind, fingerprint)
       select $1, id, current_date - $3::int, true, current_date - $4::int, $2, lower(replace($2, ' ', '')), $5, $6, 'maren|' || $2 from bank_imports where account_id = $1`,
      [card, name, bought, posted, cents, kind],
    );
  // A dinner with two friends of hers, already on a receipt.
  [{ id: dinner }] = (await sql<{ id: string }>(`with u as (select id from "user" where email = 'maren@example.com'),
      f as (insert into contacts (name, household, added_by_id) select n, false, u.id from u, unnest(array['Tor Aune', 'Signy Lie']) n returning id),
      r as (insert into receipts (status, visibility, owner_id, uploaded_by_id, paid_by_id, merchant_name, purchase_date, total_cents, split_mode, split_at) select 'filed', 'household', id, id, id, 'Dinner House', current_date - 14, 6000, 'even', now() from u returning id),
      s as (insert into receipt_shares (receipt_id, user_id, contact_id, position) select r.id, u.id, null, 0 from r, u union all select r.id, null, f.id, 1 from r, f),
      m as (insert into charge_matches (charge_id, receipt_id, state) select c.id, r.id, 'confirmed' from bank_charges c, r where c.fingerprint = 'maren|DINNER HOUSE')
    select id from r`)) as [{ id: string }];
});
test.afterAll(async () => {
  await sql("delete from bank_accounts where name in ('Maren Visa', 'Maren Checking', 'Maren Savings')");
  await sql(`delete from receipts where uploaded_by_id in (select id from "user" where email in ${PEOPLE})`);
  await sql("delete from contacts where name in ('Tor Aune', 'Signy Lie')");
  await sql(`update "user" set covered_by = null where email in ${PEOPLE}`);
  for (const x of [maren, egil]) await x.context.close();
});

const at = () => `/payback/statements/${card}/${closed}`;
const total = (p: Page) => p.getByRole("region", { name: "What’s to be paid back" });
const circle = (p: Page, store: RegExp) => p.getByRole("checkbox", { name: store });
const row = (p: Page, store: RegExp) => p.getByRole("region", { name: /charges?/ }).getByRole("button", { name: store });
/** What she said about a charge is saved. What's on the screen says so before it is, and a page loaded right then can still be without it. */
const saved = (charge: string, cents: number | null) => expect.poll(async () => (await sql<{ kept: number | null }>("select kept_cents kept from bank_charges where account_id = $1 and description = $2", [card, charge]))[0]!.kept).toBe(cents);
async function pdfText(p: Page, cents: number): Promise<string> {
  const res = await p.request.get(`/api/statements/${card}/${closed}?total=${cents}`);
  expect(res.status()).toBe(200);
  return (await extractText(await getDocumentProxy(new Uint8Array(await res.body())), { mergePages: true })).text;
}

test("she says when her card closes, and its statements are there", async () => {
  const p = maren.page;
  await p.goto("/payback");
  await p.getByRole("link", { name: /Card statements/ }).tap();
  await expect(p.getByRole("heading", { name: "Does someone pay back your card?" })).toBeVisible();
  await p.getByLabel("Closes on the").selectOption(String(Number(closed.slice(8))));
  await expect(p.getByRole("region", { name: "Not paid back yet" })).toContainText("$502.00"); // $402 and the $100 from before
  await expect(p.getByRole("link", { name: /Open now/ })).toContainText("$45.00");
  await shot(p, "statements", true);

  // What was bought on the closing day but posted later is on the next one.
  await p.goto(at());
  await expect(total(p)).toContainText("$402.00");
  await expect(total(p)).toContainText("$442.00 charged, $40.00 left out");
  await expect(p.getByRole("region", { name: "5 charges · $402.00" })).not.toContainText(/Late Poster|Payment/i);
  // Her friends owe her their parts already.
  await expect(row(p, /Dinner House/)).toContainText("$40.00 left out for Tor and Signy");
  await expect(row(p, /Dinner House/)).toContainText("of $60.00");
  await expect(circle(p, /Dinner House/)).toHaveAttribute("aria-checked", "mixed");
  await shot(p, "statement", true);
});

test("she leaves out what's hers: one charge, a part, a whole trip", async () => {
  const p = maren.page;
  await circle(p, /Lyng Cafe/i).tap();
  await expect(total(p)).toContainText("$390.00");
  await expect(row(p, /Lyng Cafe/i)).toContainText("Left out");
  await circle(p, /Lyng Cafe/i).tap();
  await expect(total(p)).toContainText("$402.00");

  await row(p, /Lyng Cafe/i).tap();
  await expect(sheet(p)).toContainText("On the statement: LYNG CAFE");
  await sheet(p).getByRole("radio", { name: "Leave out part of it" }).tap();
  await expect(sheet(p).getByRole("button", { name: "Save" })).toBeDisabled();
  await sheet(p).getByLabel("Split between").selectOption({ label: "3 people" });
  await expect(sheet(p).getByLabel("Left out")).toHaveValue("8.00");
  await expect(sheet(p)).toContainText("$4.00 is paid back.");
  await sheet(p).getByLabel("Left out").fill("12");
  await expect(sheet(p)).toContainText("It has to be less than $12.00.");
  await sheet(p).getByLabel("Left out").fill("7.50");
  await shot(p, "statement-part");
  await sheet(p).getByRole("button", { name: "Save" }).tap();
  await expect(total(p)).toContainText("$394.50");

  // A trip: by the days she bought things, not when they posted, so something on the next statement is there too.
  const day = async (n: number) => (await sql<{ d: string }>("select (current_date - $1::int)::text d", [n]))[0]!.d;
  const [first, last] = [await day(19), await day(10)];
  const bought = (store: RegExp) => sheet(p).getByRole("checkbox", { name: store });
  const late = () => sql("select kept_cents from bank_charges where account_id = $1 and description = 'LATE POSTER'", [card]);
  await p.getByRole("button", { name: "Leave out a trip" }).tap();
  await expect(sheet(p).getByRole("button", { name: "Leave them out" })).toBeDisabled();
  await sheet(p).getByLabel("First day").fill(first);
  await expect(sheet(p).getByLabel("Last day")).toHaveValue(first);
  await expect(sheet(p).getByRole("checkbox")).toHaveCount(1);
  await sheet(p).getByLabel("Last day").fill(last);
  await expect(sheet(p).getByRole("status")).toHaveText("6 of 6 charges");
  await expect(bought(/Late Poster/i)).toContainText(/On the \w+ \d+ statement/);
  await expect(bought(/Lyng Cafe/i)).toContainText("$4.50of $12.00");
  await expect(sheet(p).getByRole("button", { name: "Leave out 6 charges, $439.50" })).toBeEnabled();
  await sheet(p).getByRole("button", { name: "Select none" }).tap();
  await expect(sheet(p).getByRole("button", { name: "Leave them out" })).toBeDisabled();
  await sheet(p).getByRole("button", { name: "Select all" }).tap();
  // These weren't part of it.
  for (const store of [/Lyng Cafe/i, /Dinner House/, /Skald Books/i]) await bought(store).tap();
  await expect(bought(/Dinner House/)).not.toBeChecked();
  await expect(sheet(p).getByRole("button", { name: "Leave out 3 charges, $425.00" })).toBeEnabled();
  await shot(p, "statement-trip");
  // Closed by accident, it asks first.
  await sheet(p).getByRole("button", { name: "Close" }).tap();
  await expect(sheet(p)).toContainText("This isn’t saved yet");
  await sheet(p).getByRole("button", { name: "Leave them out" }).tap();
  await expect(toast(p)).toContainText("Left out 3 charges, $425.00");
  await expect(total(p)).toContainText("$14.50");
  expect(await late()).toEqual([{ kept_cents: 4500 }]);
  await toast(p).getByRole("button", { name: "Undo" }).last().tap();
  await expect(total(p)).toContainText("$394.50");
  expect(await late()).toEqual([{ kept_cents: null }]);
  // The app is closed right after two quick taps, before either was saved. A phone hides it first, and its page is still there then.
  const slow = (url: URL) => url.pathname === at();
  await p.route(slow, (route) => (route.request().method() === "POST" ? undefined : route.fallback()));
  await circle(p, /Nordic Air/i).tap();
  await circle(p, /Trip Hostel/i).tap();
  await expect(total(p)).toContainText("$14.50");
  await p.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(async () => (await sql("select 1 from bank_charges where account_id = $1 and kept_cents = amount_cents", [card])).length).toBe(2);
  await p.goto("about:blank");
  await p.unroute(slow);
  await p.goto(at());
  await expect(total(p)).toContainText("$14.50");
  // What's left out already isn't asked about again.
  await p.getByRole("button", { name: "Leave out a trip" }).tap();
  await sheet(p).getByLabel("First day").fill(first);
  await sheet(p).getByLabel("Last day").fill(last);
  await expect(sheet(p)).toContainText("2 other charges from then are left out already.");
  await expect(bought(/Nordic Air/i)).toHaveCount(0);
  await sheet(p).getByRole("button", { name: "Close" }).tap();
  await expect(sheet(p)).toHaveCount(0);
  // Said out loud, all of the dinner can be on it again.
  await row(p, /Dinner House/).tap();
  await sheet(p).getByRole("radio", { name: "All of it is paid back" }).tap();
  await sheet(p).getByRole("button", { name: "Save" }).tap();
  await expect(total(p)).toContainText("$54.50");
  await circle(p, /Dinner House/).tap();
  await circle(p, /Dinner House/).tap();
  await expect(total(p)).toContainText("$14.50");
  await saved("DINNER HOUSE", null);
});

test("with everything left out, there's nothing to ask for", async () => {
  const p = maren.page;
  const older = p.getByRole("link", { name: /Nothing to pay back/ });
  await p.goto("/payback/statements");
  await p.getByRole("link", { name: /\$100\.00/ }).tap();
  await circle(p, /Older Things/i).tap();
  await expect(total(p)).toContainText("There’s nothing to pay back.");
  await expect(p.getByRole("button", { name: "Get PDF" })).toHaveCount(0);
  await expect(p.getByRole("button", { name: "Mark as paid" })).toHaveCount(0);
  await saved("OLDER THINGS", 10000);
  await p.goto("/payback/statements");
  await expect(older).toBeVisible();
  await older.tap();
  await circle(p, /Older Things/i).tap();
  await expect(p.getByRole("button", { name: "Get PDF" })).toBeEnabled();
  await p.goto(at());
});

test("the PDF says what's asked for, and nothing about the rest", async () => {
  const p = maren.page;
  const text = await pdfText(p, 1450);
  expect(text).toContain("$14.50 to pay back");
  expect(text).toMatch(/Dinner House\s+\$20\.00/);
  expect(text).toMatch(/Lyng Cafe\s+\$4\.50/i);
  for (const secret of [/nordic/i, /hostel/i, /60\.00/, /40\.00/, /12\.00/, /7\.50/, /Tor|Signy/, /left out/i, /442/]) expect(text).not.toMatch(secret);
  // It has to be what's on her screen.
  expect((await p.request.get(`/api/statements/${card}/${closed}?total=1451`)).status()).toBe(409);
  const [file] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Get PDF" }).tap()]);
  expect(file.suggestedFilename()).toBe(`maren-visa-${closed}.pdf`);
  await file.saveAs("data/e2e/statement.pdf");
  expect((await readFile("data/e2e/statement.pdf")).subarray(0, 5).toString()).toBe("%PDF-");
});

test("nobody else gets to see any of it, her father included", async () => {
  const p = egil.page;
  await p.goto("/payback");
  await expect(p.getByRole("heading", { level: 1, name: "Paying back" })).toBeVisible();
  await expect(p.getByRole("link", { name: /Card statements/ })).toHaveCount(0);
  for (const path of [at(), `/api/statements/${card}/${closed}`, `/api/statements/${card}/${closed}?total=1450`]) expect((await p.request.get(path)).status()).toBe(404);
  expect(await (await p.request.get("/payback/statements")).text()).not.toContain("Maren Visa");
  // Nor can he change what she left out, and another website can't in her name.
  const kept = () => sql<{ id: string; kept_cents: number | null }>("select id, kept_cents from bank_charges where account_id = $1 order by id", [card]);
  const was = await kept();
  const say = (who: Page, origin: string) => who.request.post("/api/statements/keep", { data: was.map((x) => [x.id, 0]), headers: { origin } });
  const home = new URL(p.url()).origin;
  expect((await say(p, home)).status()).toBe(204);
  expect((await say(maren.page, "https://evil.example")).status()).toBe(403);
  expect((await maren.page.request.post("/api/statements/keep", { data: [["x", 0]], headers: { origin: home } })).status()).toBe(400);
  expect(await kept()).toEqual(was);
  // What her own phone asks for to list a trip, he gets no answer to.
  await maren.page.goto(at());
  const [asked] = await Promise.all([maren.page.waitForRequest((r) => r.method() === "POST" && "next-action" in r.headers()), maren.page.getByRole("button", { name: "Leave out a trip" }).tap()]);
  const ask = async (who: Page) => (await who.request.post(asked.url(), { headers: { "next-action": asked.headers()["next-action"]!, "content-type": "text/plain;charset=UTF-8", accept: "text/x-component", origin: home }, data: asked.postData()! })).text();
  expect(await ask(maren.page)).toMatch(/Older Things/i);
  expect(await ask(p)).not.toMatch(/Older Things|Late Poster/i);
  await sheet(maren.page).getByRole("button", { name: "Close" }).tap();
  // The dinner is a receipt like any other, but not who else was there.
  await p.goto(`/receipts/${dinner}`);
  await expect(p.getByText("Maren Holt").first()).toBeVisible();
  await expect(p.getByRole("button", { name: /^For/ })).toHaveCount(0);
  await p.goto("/receipts?q=dinner+house");
  await expect(p.getByRole("link", { name: /Dinner House/ })).toBeVisible();
  for (const path of [`/receipts/${dinner}`, `/receipts/${dinner}?edit=1`, "/receipts?q=dinner+house"]) expect(await (await p.request.get(path)).text()).not.toMatch(/Tor Aune|Signy Lie/);
  // She still sees them.
  await maren.page.goto(`/receipts/${dinner}`);
  await expect(maren.page.getByRole("button", { name: /^For/ })).toContainText("Tor Aune");
});

test("money that came in for it is asked about, and what's paid can be taken back", async () => {
  const p = maren.page;
  await sql(
    `with u as (select id from "user" where email = 'maren@example.com'),
      a as (insert into bank_accounts (kind, name, added_by_id, holder_id, visibility) select 'checking', 'Maren Checking', id, id, 'private' from u returning id),
      i as (insert into bank_imports (account_id, from_date, to_date, added) select id, current_date - 30, current_date, 1 from a returning id, account_id)
     insert into bank_charges (account_id, import_id, date, description, key, amount_cents, kind, fingerprint) select account_id, id, current_date - 6, 'Online Transfer from CHK ...0000', 'transfer', -1450, 'transfer', 'maren|paid' from i`,
  );
  // She moved as much from her own savings, to pay the card. That's nobody paying her back.
  await sql(`with u as (select id from "user" where email = 'maren@example.com'),
      s as (insert into bank_accounts (kind, name, added_by_id, holder_id, visibility) select 'checking', 'Maren Savings', id, id, 'private' from u returning id),
      i as (insert into bank_imports (account_id, from_date, to_date, added) select id, current_date - 30, current_date, 1 from (select id from s union all select id from bank_accounts where name = 'Maren Checking') x returning id, account_id)
     insert into bank_charges (account_id, import_id, date, description, key, amount_cents, kind, fingerprint)
      select account_id, id, current_date - 8, 'Online Transfer', 'transfer', case when account_id = (select id from s) then 1450 else -1450 end, 'transfer', 'maren|own|' || account_id from i`);
  await p.goto("/payback/statements");
  await expect(p.getByRole("link", { name: /Paid back\? \$14\.50 came in/ })).toBeVisible();
  await p.goto(at());
  await expect(p.getByRole("region", { name: "Was this paid back?" })).toContainText("CHK ...0000");
  await shot(p, "statement-paid-question");
  await p.getByRole("region", { name: "Was this paid back?" }).getByRole("button", { name: "Yes" }).tap();
  await expect(toast(p)).toContainText("Paid back $14.50");
  await expect(total(p)).toContainText(/Paid back on/);
  await expect(p.getByRole("region", { name: "Was this paid back?" })).toHaveCount(0);
  await shot(p, "statement-paid", true);
  await p.getByRole("button", { name: "Not paid after all" }).tap();
  await expect(total(p)).toContainText("To be paid back");

  // By hand, and less than what's left on it.
  await p.getByRole("button", { name: "Mark as paid" }).tap();
  await expect(sheet(p).getByLabel("Amount")).toHaveValue("14.50");
  await sheet(p).getByLabel("Amount").fill("10");
  await sheet(p).getByRole("button", { name: "Save" }).tap();
  await expect(total(p)).toContainText("$4.50 of what’s left below wasn’t paid back.");
  await p.goto("/payback");
  await expect(p.getByRole("link", { name: /Card statements/ })).toContainText("1 statement not paid back yet");
});

test("then her receipts don't make anyone owe for the same things twice", async () => {
  const p = maren.page;
  await sql(`update "user" set covered_by = 'u:' || (select id from "user" where email = 'egil@example.com') where email = 'maren@example.com'`);
  await p.goto("/payback/people");
  await expect(p.getByRole("link", { name: /Paid back by statement/ })).toBeVisible();
  await expect(p.getByLabel("Covered by")).toHaveCount(0);
  await p.goto("/scan");
  await p.locator("input[capture]").first().setInputFiles({ name: "r.jpg", mimeType: "image/jpeg", buffer: await sharp({ create: { width: 600, height: 900, channels: 3, background: "#a7c4a0" } }).jpeg().toBuffer() });
  await expect(sheet(p)).toBeVisible();
  await expect(sheet(p).getByRole("switch", { name: /cover/ })).toHaveCount(0);
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Discard" }).tap();
});
