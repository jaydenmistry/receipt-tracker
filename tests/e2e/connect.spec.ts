import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { BrowserContext, Page } from "playwright/test";
import { e2eEnv } from "./env.mjs";
import { expect, sheet, sql, swipe, test, toast } from "./helpers";
import { fakePlaid } from "./plaid";

test.describe.configure({ mode: "serial" });

// Not the blocking kind: the stand-in bank has to answer from this process meanwhile.
const run = async (...args: string[]) => (await promisify(execFile)("npx", ["tsx", "--conditions=react-server", "scripts/cli.ts", ...args], { env: e2eEnv })).stdout;
const shot = (page: Page, name: string) => page.waitForTimeout(400).then(() => page.screenshot({ path: `data/e2e/shots/${name}.png`, fullPage: true }));
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
const charges = () => sql<{ d: string; c: number; k: string; f: string; r: string | null }>(`select c.description d, c.amount_cents c, c.kind k, c.fingerprint f, (select r.merchant_name from charge_matches m join receipts r on r.id = m.receipt_id where m.charge_id = c.id and m.state in ('auto', 'confirmed')) r
  from bank_charges c join bank_accounts a on a.id = c.account_id join "user" u on u.id = a.added_by_id where u.email = 'wren@example.com' order by c.date, c.description`);

let bank: Awaited<ReturnType<typeof fakePlaid>>;
let context: BrowserContext;
let page: Page;

/** Wren, who nobody else's test uses: her checking account stays private, so it isn't in theirs. */
test.beforeAll(async ({ browser }) => {
  bank = await fakePlaid();
  bank.state.accounts = [
    { account_id: "chk", name: "Everyday Checking", mask: "7001", type: "depository", subtype: "checking" },
    { account_id: "crd", name: "Rewards Visa", mask: "7002", type: "credit", subtype: "credit card" },
    { account_id: "ira", name: "IRA", mask: "7003", type: "investment", subtype: "ira" },
  ];
  const link = (await run("create-invite", "wren@example.com")).match(/http\S+\/invite\/\S+/)![0];
  context = await browser.newContext({ baseURL: "http://localhost:3200", storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, extraHTTPHeaders: { "cf-connecting-ip": "203.0.113.120" } });
  page = await context.newPage();
  await page.goto(link);
  await page.getByLabel("Your name").fill("Wren Wells");
  await page.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await page.getByLabel("Confirm password").fill("correct horse battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await sql(`update "user" set tour_seen_at = now() where email = 'wren@example.com'`);
  // Her receipt, and the same charge from a file she uploaded last week.
  await sql(`insert into receipts (status, owner_id, uploaded_by_id, visibility, merchant_name, total_cents, purchase_date) select 'filed', id, id, 'private', 'Feed Cafe', 1234, $1 from "user" where email = 'wren@example.com'`, [day(3)]);
  await sql(
    `with u as (select id from "user" where email = 'wren@example.com'),
      a as (insert into bank_accounts (kind, name, last4s, holder_id, added_by_id, visibility) select 'checking', 'My checking', '{7001}', id, id, 'private' from u returning id),
      i as (insert into bank_imports (account_id, from_date, to_date, added) select id, $1::date, $1::date, 1 from a returning id, account_id)
     insert into bank_charges (account_id, import_id, date, description, key, amount_cents, kind, fingerprint) select account_id, id, $1::date, 'FEED BOOKSHOP ATLANTA GA', 'feedbookshop', 4200, 'purchase', 'from-a-file' from i`,
    [day(6)],
  );
});
test.afterAll(async () => {
  await sql("delete from receipts where merchant_name = 'Feed Cafe'");
  await context.close();
  await bank.close();
});

test("connect a bank: sign in there, pick accounts, charges find their receipts", async () => {
  await page.goto("/bank");
  await page.getByRole("link", { name: /^Connect a bank/ }).tap();
  await expect(page.getByText("Receipts never sees your bank password.")).toBeVisible();
  await shot(page, "connect-intro");

  // Changing your mind on the bank's page.
  await page.getByRole("button", { name: "Continue to Plaid" }).tap();
  await expect(page.getByRole("heading", { name: "Pretend Bank" })).toBeVisible();
  await page.getByRole("link", { name: "Leave" }).tap();
  await expect(page.getByText("Nothing was connected.")).toBeVisible();

  // The phone loses its way back: Bank charges picks it up again.
  await page.getByRole("button", { name: "Continue to Plaid" }).tap();
  await expect(page.getByRole("heading", { name: "Pretend Bank" })).toBeVisible();
  bank.allow();
  await page.goto("/bank");
  await page.getByRole("link", { name: "Finish connecting your bank" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Pretend Bank" })).toBeVisible();
  await expect(page.getByText("IRA")).toHaveCount(0);
  await expect(page.getByText("Carries on from My checking")).toBeVisible();
  await expect(page.getByText("Everyone in the household sees a card’s charges.")).toBeVisible();
  await page.getByRole("switch", { name: /Rewards Visa/ }).tap();
  await shot(page, "connect-setup");
  await page.getByRole("button", { name: "Bring in charges" }).tap();
  await expect(page).toHaveURL(/\/bank$/);

  // The key to her bank is only stored encrypted.
  const [row] = await sql<{ token: string; n: number }>("select token, (select count(*)::int from bank_connections) n from bank_connections");
  expect(row!.token).toMatch(/^v1\./);
  expect(row!.n).toBe(1);

  bank.state.pages = [
    {
      added: [
        { transaction_id: "cafe", account_id: "chk", amount: 12.34, date: day(2), original_description: "SQ *FEED CAFE 404 555 0199" },
        { transaction_id: "book", account_id: "chk", amount: 42, date: day(5), original_description: "FEED BOOKSHOP" },
        { transaction_id: "ancient", account_id: "chk", amount: 9.99, date: day(200), original_description: "ANCIENT SHOP" },
        { transaction_id: "wait", account_id: "chk", amount: 5, date: day(0), original_description: "STILL PENDING", pending: true },
        { transaction_id: "card", account_id: "crd", amount: 77, date: day(1), original_description: "NOT CHOSEN" },
      ],
    },
    { added: [{ transaction_id: "bill", account_id: "chk", amount: 300, date: day(1), original_description: "CHASE CREDIT CRD AUTOPAY", primary: "LOAN_PAYMENTS" }] },
  ];
  expect(await run("bank-sync")).toContain("Pretend Bank: done");
  // Both pages, once each: the file's charge was taken over, and the old, pending and unpicked ones left out.
  expect((await charges()).map((x) => [x.d, x.c, x.k, x.f, x.r])).toEqual([
    ["FEED BOOKSHOP", 4200, "purchase", "plaid|book", null],
    ["SQ *FEED CAFE", 1234, "purchase", "plaid|cafe", "Feed Cafe"],
    ["CHASE CREDIT CRD AUTOPAY", 30000, "transfer", "plaid|bill", null],
  ]);
  await page.goto("/bank?view=matched");
  await expect(page.getByText("Feed Cafe").first()).toBeVisible();
  expect(await run("bank-sync")).toContain("done"); // nothing new: nothing doubled
  expect(await charges()).toHaveLength(3);
});

test("fetched again from the start, it learns when charges posted and changes nothing else", async () => {
  // As after the update that began keeping it. She had said that one of them does need a receipt.
  await sql("update bank_charges set posted = null where fingerprint like 'plaid|%'");
  await sql("update bank_charges set kind = 'purchase' where fingerprint = 'plaid|bill'");
  const before = await charges();
  await sql("update bank_connections set cursor = null");
  expect(await run("bank-sync")).toContain("done");
  expect(await charges()).toEqual(before);
  const posted = await sql<{ f: string; p: string }>("select fingerprint f, posted::text p from bank_charges where fingerprint in ('plaid|book', 'plaid|cafe', 'plaid|bill') order by posted");
  expect(posted.map((x) => [x.f, x.p])).toEqual([
    ["plaid|book", day(5)],
    ["plaid|cafe", day(2)],
    ["plaid|bill", day(1)],
  ]);
  await sql("update bank_charges set kind = 'transfer' where fingerprint = 'plaid|bill'");
});

test("the bank changes its mind, and a sign-in runs out", async () => {
  bank.state.pages.push({ modified: [{ transaction_id: "book", account_id: "chk", amount: 44.5, date: day(5), original_description: "FEED BOOKSHOP" }], removed: ["cafe"], added: [{ transaction_id: "cafe2", account_id: "chk", amount: 12.34, date: day(2), original_description: "SQ *FEED CAFE" }] });
  bank.state.failing["/transactions/sync"] = ["TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION"];
  expect(await run("bank-sync")).toContain("done");
  expect((await charges()).map((x) => [x.c, x.f, x.r])).toEqual([
    [4450, "plaid|book", null],
    [1234, "plaid|cafe2", "Feed Cafe"],
    [30000, "plaid|bill", null],
  ]);

  // A hiccup is only noted; losing the sign-in asks for it, once.
  bank.state.failing["/transactions/sync"] = ["INSTITUTION_DOWN"];
  expect(await run("bank-sync")).toContain("retry (INSTITUTION_DOWN");
  await page.goto("/bank");
  await expect(page.getByText("wants you to sign in again")).toHaveCount(0);
  bank.state.failing["/transactions/sync"] = ["ITEM_LOGIN_REQUIRED", "ITEM_LOGIN_REQUIRED"];
  await run("bank-sync");
  await run("bank-sync");
  expect((await sql<{ n: number }>("select count(*)::int n from jobs where payload->>'kind' = 'bank_login'"))[0]!.n).toBe(1);
  await page.goto("/bank");
  await expect(page.getByText("Pretend Bank wants you to sign in again.")).toBeVisible();
  await shot(page, "connect-again");
  await page.getByRole("button", { name: "Sign in", exact: true }).tap();
  await page.getByRole("link", { name: "Allow" }).tap();
  await expect(page.getByRole("heading", { name: "Signed in again" })).toBeVisible();
  await page.getByRole("link", { name: "Done" }).tap();
  await expect(page.getByText("wants you to sign in again")).toHaveCount(0);
});

test("pulling Bank charges down asks the bank now", async () => {
  bank.state.pages.push({ added: [{ transaction_id: "tulips", account_id: "chk", amount: 18, date: day(1), original_description: "FEED TULIPS" }] });
  await page.goto("/bank");
  await expect(page.getByText("FEED TULIPS")).toHaveCount(0);
  await sql("delete from jobs where type = 'bank-sync'");
  await sql("update bank_connections set synced_at = now() - interval '10 minutes'");
  await swipe(page, [200, 300], [200, 480], 14);
  // The worker isn't running here: this does what it would, once the page has asked for it.
  const asked = () => sql<{ n: number }>("select count(*)::int n from jobs where type = 'bank-sync' and status = 'pending'").then((r) => r[0]!.n);
  await expect.poll(asked).toBe(1);
  expect(await run("bank-sync")).toContain("done");
  await sql("update jobs set status = 'done', finished_at = now() where type = 'bank-sync'");
  await expect(page.getByText(/feed tulips/i).first()).toBeVisible();

  // Not again so soon after.
  await expect(page.getByText("Up to date")).toBeAttached();
  await page.waitForTimeout(1200);
  await swipe(page, [200, 300], [200, 480], 14);
  await page.waitForTimeout(700);
  expect(await asked()).toBe(0);
  // The bank takes it back.
  bank.state.pages.push({ removed: ["tulips"] });
  expect(await run("bank-sync")).toContain("done");
  expect(await charges()).toHaveLength(3);
});

test("an account allowed at the bank later comes in by itself, but a card is asked about", async ({ page: alex }) => {
  const before = await charges();
  // Plaid hands these out before the app has heard of the accounts.
  bank.state.pages.push({
    added: [
      { transaction_id: "interest", account_id: "sav", amount: -1.23, date: day(4), original_description: "INTEREST PAYMENT" },
      { transaction_id: "moved", account_id: "sav", amount: 250, date: day(2), original_description: "Online Transfer to CHK ...7001", primary: "TRANSFER_OUT" },
      { transaction_id: "trip", account_id: "new", amount: 88, date: day(1), original_description: "TRAVEL CARD SHOP" },
    ],
  });
  expect(await run("bank-sync")).toContain("done");
  expect(await charges()).toEqual(before);

  bank.state.accounts.push({ account_id: "sav", name: "PREMIER SAVINGS", mask: "7009", type: "depository", subtype: "savings" }, { account_id: "new", name: "Travel Card", mask: "7010", type: "credit", subtype: "credit card" });
  expect(await run("bank-sync")).toContain("done");
  const after = await charges();
  expect(after.map((x) => x.f).sort()).toEqual([...before.map((x) => x.f), "plaid|interest", "plaid|moved"].sort());
  expect(after.find((x) => x.f === "plaid|moved")!.k).toBe("transfer");
  expect(await sql("select name, kind, visibility from bank_accounts where feed_id = 'sav'")).toEqual([{ name: "Premier Savings", kind: "checking", visibility: "private" }]);
  await page.goto("/settings/cards");
  await expect(page.getByRole("region", { name: "Checking and savings" }).getByRole("button", { name: /Premier Savings/ })).toContainText("7009");
  await shot(page, "connect-savings");
  expect(await (await alex.request.get("/settings/cards")).text()).not.toContain("Premier Savings");

  // Only the card that's new: she said no to the other one when she connected.
  await page.goto("/bank");
  await page.getByRole("link", { name: /A new card at Pretend Bank/ }).tap();
  await expect(page.getByRole("switch", { name: /Travel Card/ })).toBeChecked();
  await expect(page.getByText(/Rewards Visa|Premier Savings/)).toHaveCount(0);
  await shot(page, "connect-new-card");
  await page.getByRole("button", { name: "No, leave it out" }).tap();
  await expect(page).toHaveURL(/\/bank$/);
  await expect(page.getByRole("link", { name: /A new card/ })).toHaveCount(0);

  // Neither that one nor an account she takes off the list comes back.
  await page.goto("/settings/cards");
  await page.getByRole("button", { name: /Premier Savings/ }).tap();
  await sheet(page).getByRole("button", { name: "Remove account" }).tap();
  await sheet(page).getByRole("alertdialog").getByRole("button", { name: "Remove" }).tap();
  await expect(page.getByRole("button", { name: /Premier Savings/ })).toHaveCount(0);
  expect(await run("bank-sync")).toContain("done");
  expect(await charges()).toEqual(before);
  await page.goto("/bank");
  await expect(page.getByRole("link", { name: /A new card/ })).toHaveCount(0);
});

test("an account that gets another id at Plaid carries on where it was", async () => {
  const before = await charges();
  const [was] = await sql<{ id: string }>("select id from bank_accounts where feed_id = 'chk'");
  bank.state.accounts[0]!.account_id = "chk-2";
  for (const p of bank.state.pages) for (const t of [...(p.added ?? []), ...(p.modified ?? [])]) if (t.account_id === "chk") t.account_id = "chk-2";
  expect(await run("bank-sync")).toContain("done");
  expect(await sql("select id, feed_id from bank_accounts where connection_id is not null")).toEqual([{ id: was!.id, feed_id: "chk-2" }]);
  expect(await charges()).toEqual(before);
});

test("only hers to see, and ending it keeps the charges", async ({ page: alex }) => {
  await alex.goto("/settings/cards");
  await expect(alex.getByText("Connected banks")).toBeVisible();
  await expect(alex.getByText("Pretend Bank")).toHaveCount(0);
  await alex.goto("/settings/system");
  await expect(alex.getByText(/1 bank connected/)).toBeVisible();

  await page.goto("/settings/cards");
  await expect(page.getByRole("button", { name: /My checking/ })).toContainText("connected");
  await page.getByRole("button", { name: /Pretend Bank/ }).tap();
  await sheet(page).getByRole("button", { name: "Disconnect" }).tap();
  await expect(sheet(page).getByText("The ones already here stay.")).toBeVisible();
  await shot(page, "connect-end");
  await sheet(page).getByRole("button", { name: "Disconnect" }).tap();
  await expect(toast(page)).toContainText("Pretend Bank disconnected");
  expect(bank.state.removed).toEqual(["access-public-link-2"]);
  expect(await sql("select 1 from bank_connections")).toEqual([]);
  expect(await charges()).toHaveLength(3);
});
