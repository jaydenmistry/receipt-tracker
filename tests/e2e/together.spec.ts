import type { BrowserContext, Page } from "playwright/test";
import sharp from "sharp";
import { ORIGIN } from "./env.mjs";
import { added, expect, joinAs, sheet, sql, test, toast } from "./helpers";

test.describe.configure({ mode: "serial" });

/** Berit and Anders pay together. Signe, their daughter, has a balance of her own. */
type Someone = { context: BrowserContext; page: Page };
let berit: Someone;
let anders: Someone;
let signe: Someone;
const EMAILS = "('berit@example.com', 'anders@example.com', 'signe@example.com')";

test.beforeAll(async ({ browser }) => {
  berit = await joinAs(browser, "Berit Moss", "berit@example.com", "203.0.113.195");
  anders = await joinAs(browser, "Anders Moss", "anders@example.com", "203.0.113.196");
  signe = await joinAs(browser, "Signe Moss", "signe@example.com", "203.0.113.197");
  await together(true);
  // A card everyone in the household sees, and it's Signe's.
  await sql(`insert into bank_accounts (kind, name, last4s, holder_id, added_by_id, visibility) select 'card', 'Signe Visa', '{7788}', id, id, 'household' from "user" where email = 'signe@example.com'`);
});
test.afterAll(async () => {
  await sql("delete from bank_accounts where name = 'Signe Visa'");
  await sql(`delete from receipts where uploaded_by_id in (select id from "user" where email in ${EMAILS})`);
  await together(false);
  for (const x of [berit, anders, signe]) await x.context.close();
});

async function together(on: boolean) {
  await sql(`update "user" set settle_group_id = null where email in ${EMAILS}`);
  await sql("delete from settle_groups where name = 'Old Mosses'");
  if (on) await sql(`with g as (insert into settle_groups (name) values ('Old Mosses') returning id) update "user" set settle_group_id = g.id from g where email in ('berit@example.com', 'anders@example.com')`);
}

let shade = 40;
const photo = () => sharp({ create: { width: 600, height: 900, channels: 3, background: { r: (shade += 9), g: 190, b: 170 } } }).jpeg().toBuffer();
const chip = (p: Page, name: string) => sheet(p).getByRole("group", { name: "Who’s it for?" }).getByRole("button", { name, exact: true });
const picked = (p: Page, name: string) => expect(chip(p, name)).toHaveAttribute("aria-pressed", "true");
const forRow = (p: Page) => p.getByRole("button", { name: /^For/ });
const shot = (p: Page, name: string) => p.waitForTimeout(400).then(() => p.screenshot({ path: `data/e2e/shots/${name}.png` }));

async function photograph(p: Page) {
  await p.goto("/scan");
  await p.locator("input[capture]").first().setInputFiles({ name: "r.jpg", mimeType: "image/jpeg", buffer: await photo() });
}
async function saveIt(p: Page) {
  await sheet(p).getByRole("button", { name: "Save receipt" }).tap();
  await added(p);
}
interface State {
  id: string;
  mode: string | null;
  owner: string;
  payer: string | null;
  said: boolean;
  who: string[];
}
const SELECT = `select r.id, r.split_mode mode, o.email owner, p.email payer, r.split_at is not null said, coalesce((select array_agg(u.email order by u.email) from receipt_shares s join "user" u on u.id = s.user_id where s.receipt_id = r.id), '{}') who
  from receipts r left join "user" o on o.id = r.owner_id left join "user" p on p.id = r.paid_by_id`;
const latest = async (email: string) => (await sql<State & Record<string, unknown>>(`${SELECT} where r.uploaded_by_id = (select id from "user" where email = $1) order by r.created_at desc limit 1`, [email]))[0]!;
const state = async (id: string) => (await sql<State & Record<string, unknown>>(`${SELECT} where r.id = $1`, [id]))[0]!;
/** As if it had been read. */
const read = (id: string, store: string, cents: number, last4: string | null = null) => sql("update receipts set status = 'filed', merchant_name = $2, total_cents = $3, purchase_date = current_date, card_last4 = $4, extracted_at = now() where id = $1", [id, store, cents, last4]);
const BOTH = ["anders@example.com", "berit@example.com"];

let groceries: string;

test("someone who pays together with others starts out for all of them, and nobody owes anything", async () => {
  const p = berit.page;
  await photograph(p);
  await picked(p, "Old Mosses");
  await expect(sheet(p).getByLabel("Paid by")).toHaveCount(0);
  await shot(p, "starts-together");
  await saveIt(p);
  const r = await latest("berit@example.com");
  expect(r).toMatchObject({ mode: "even", owner: "berit@example.com", payer: null, said: false, who: BOTH });
  groceries = r.id;

  // Paid with Signe's card, as it turns out. Nobody said so, so nobody owes her.
  await read(groceries, "Fjord Market", 2460, "7788");
  for (const x of [berit, signe]) {
    await x.page.goto("/payback");
    await expect(x.page.getByRole("heading", { level: 1, name: "Paying back" })).toBeVisible();
    await expect(x.page.getByRole("link", { name: /Signe|Old Mosses/ })).toHaveCount(0);
  }
  // It's offered, and only counts once someone says so.
  await p.goto(`/receipts/${groceries}`);
  await expect(forRow(p)).toHaveText(/Old Mosses/);
  await expect(p.getByText("Paid by")).toHaveCount(0);
  await forRow(p).tap();
  await expect(sheet(p)).toContainText("You owe Signe $24.60.");
  await p.keyboard.press("Escape");
  await expect(sheet(p)).toHaveCount(0);
  expect((await state(groceries)).payer).toBeNull();
});

test("everyone else still starts with themselves, and says when it's for everyone", async () => {
  const p = signe.page;
  await photograph(p);
  await picked(p, "Me");
  await chip(p, "Everyone").tap();
  await picked(p, "Everyone");
  await expect(sheet(p)).toContainText("The others will owe you their share.");
  await shot(p, "for-everyone");
  await saveIt(p);
  const r = await latest("signe@example.com");
  const [{ n } = { n: 0 }] = await sql<{ n: number }>(`select ((select count(*) from "user" where not disabled) + (select count(*) from contacts where household and not archived))::int n`);
  const [{ shares } = { shares: 0 }] = await sql<{ shares: number }>("select count(*)::int shares from receipt_shares where receipt_id = $1", [r.id]);
  expect(shares).toBeGreaterThan(2);
  expect(Math.abs(shares - n)).toBeLessThan(4); // others join and leave while this runs
  expect(r).toMatchObject({ mode: "even", owner: "signe@example.com", payer: "signe@example.com", said: true });
  await read(r.id, "Harbor Dinner", shares * 1000);
  await p.goto("/payback");
  await expect(p.getByRole("link", { name: /Old Mosses owe you/ })).toContainText("$20.00");
  await sql("delete from receipts where id = $1", [r.id]);
});

test("made private, it's only theirs again, unless someone said otherwise", async () => {
  const p = berit.page;
  // While adding: a present shouldn't show up for the other one.
  await photograph(p);
  await sheet(p).getByRole("switch", { name: "Private" }).tap();
  await picked(p, "Me");
  await sheet(p).getByRole("switch", { name: "Private" }).tap();
  await picked(p, "Old Mosses");
  await sheet(p).getByRole("switch", { name: "Private" }).tap();
  await saveIt(p);
  const present = await latest("berit@example.com");
  expect(present).toMatchObject({ mode: null, owner: "berit@example.com", said: false, who: [] });
  expect((await anders.page.request.get(`/receipts/${present.id}`)).status()).toBe(404);

  // And afterwards.
  await p.goto(`/receipts/${groceries}`);
  await p.getByRole("button", { name: "Edit", exact: true }).tap();
  const who = p.getByRole("combobox", { name: "For", exact: true });
  await expect(who.locator("option:checked")).toHaveText("Old Mosses");
  await p.getByRole("switch", { name: "Private" }).tap();
  await expect(who.locator("option:checked")).toHaveText("Me");
  await p.getByRole("button", { name: "Done" }).first().tap();
  await expect(forRow(p)).toHaveText(/Me/);
  expect((await anders.page.request.get(`/receipts/${groceries}`)).status()).toBe(404);
  await p.getByRole("button", { name: "Edit", exact: true }).tap();
  await p.getByRole("switch", { name: "Private" }).tap();
  await p.getByRole("button", { name: "Done" }).first().tap();
  await expect(forRow(p)).toHaveText(/Old Mosses/);
  expect(await state(groceries)).toMatchObject({ mode: "even", payer: null, said: false, who: BOTH });

  // Picked, it stays: that's who may see it.
  await sql("update receipts set split_at = now() where id = $1", [groceries]);
  await p.goto(`/receipts/${groceries}`);
  await p.getByRole("button", { name: "Edit", exact: true }).tap();
  await p.getByRole("switch", { name: "Private" }).tap();
  await expect(who.locator("option:checked")).toHaveText("Old Mosses");
  await p.getByRole("button", { name: "Done" }).first().tap();
  await expect(p.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  expect((await anders.page.request.get(`/receipts/${groceries}`)).status()).toBe(200);
  await sql("update receipts set split_at = null, visibility = 'household' where id = $1", [groceries]);
});

test("just for one of them, and what arrives without anyone being asked", async () => {
  const p = berit.page;
  await photograph(p);
  await chip(p, "Me").tap();
  await saveIt(p);
  expect(await latest("berit@example.com")).toMatchObject({ mode: null, owner: "berit@example.com", payer: null, said: true, who: [] });

  // An email, or a page from before there was a choice, says nothing about it.
  const post = async (fields: Record<string, string>) => {
    const res = await berit.context.request.post("/api/receipts", { headers: { origin: ORIGIN }, multipart: { files: { name: "p.jpg", mimeType: "image/jpeg", buffer: await photo() }, ...fields } });
    expect(res.status()).toBe(201);
    return state(((await res.json()) as { receipts: { id: string }[] }).receipts[0]!.id);
  };
  expect(await post({})).toMatchObject({ mode: "even", payer: null, said: false, who: BOTH });
  expect(await post({ visibility: "private" })).toMatchObject({ mode: null, payer: null, said: false, who: [] });
  const ids = Object.fromEntries((await sql<{ id: string; email: string }>(`select id, email from "user" where email in ${EMAILS}`)).map((x) => [x.email.split("@")[0], x.id]));
  // Which of the two paid makes no difference, so it stays open: a card on it mustn't decide that somebody owes.
  expect(await post({ forWho: `u:${ids.anders},u:${ids.berit}`, paidById: ids.berit! })).toMatchObject({ mode: "even", payer: null, said: true, who: BOTH });
  // For someone who owes her: she paid, unless she says who did.
  expect(await post({ forWho: `u:${ids.signe}` })).toMatchObject({ owner: "signe@example.com", payer: "berit@example.com", said: true });
  expect(await post({ forWho: `u:${ids.anders},u:${ids.berit}`, paidById: ids.signe! })).toMatchObject({ payer: "signe@example.com", said: true, who: BOTH });
});

test("a return still goes to whoever the purchase was for, and back again", async () => {
  const p = berit.page;
  const [store] = await sql<{ id: string }>("insert into merchants (key, name) values ('pineoutfitters', 'Pine Outfitters') on conflict (key) do update set name = excluded.name returning id");
  const make = async (email: string, days: number, cents: number, returned: boolean) => {
    const [r] = await sql<{ id: string }>(
      `insert into receipts (status, visibility, owner_id, uploaded_by_id, merchant_id, merchant_name, purchase_date, total_cents, review_reasons, category_id)
       select $5, 'household', id, id, $1, 'Pine Outfitters', current_date - $3::int, $4, $6, (select id from categories where parent_id is null limit 1) from "user" where email = $2 returning id`,
      [store!.id, email, days, cents, returned ? "needs_review" : "filed", returned ? ["low_confidence"] : []],
    );
    await sql("insert into line_items (receipt_id, position, description, total_cents, returned) values ($1, 0, 'WOOL HAT GREY', $2, $3)", [r!.id, cents, returned]);
    return r!.id;
  };
  const bought = await make("signe@example.com", 12, 3000, false);
  const back = await make("berit@example.com", 1, -3000, true);
  // As hers start out.
  await sql("update receipts set split_mode = 'even' where id = $1", [back]);
  await sql(`insert into receipt_shares (receipt_id, user_id, position) select $1, id, row_number() over (order by email) - 1 from "user" where email in ('berit@example.com', 'anders@example.com')`, [back]);

  await p.goto(`/review?id=${back}`);
  await p.getByRole("button", { name: "Yes", exact: true }).tap();
  await expect(toast(p)).toContainText("Filed Pine Outfitters");
  await expect.poll(async () => (await state(back)).owner).toBe("signe@example.com");
  expect(await state(back)).toMatchObject({ mode: null, said: false, who: [] });
  await p.goto(`/receipts/${back}`);
  await p.getByRole("button", { name: "It isn’t from this one" }).tap();
  await expect(p.getByText("The original receipt isn’t here")).toBeVisible();
  expect(await state(back)).toMatchObject({ mode: "even", owner: "berit@example.com", payer: null, said: false, who: BOTH });
  await sql("delete from receipts where id in ($1, $2)", [back, bought]);
});

test("if they stop paying together, nothing they shared turns into a debt", async () => {
  await together(false);
  await berit.page.goto("/payback");
  await expect(berit.page.getByRole("heading", { level: 1, name: "Paying back" })).toBeVisible();
  await expect(berit.page.getByRole("link", { name: /Anders/ })).toHaveCount(0);
  await photograph(berit.page);
  await picked(berit.page, "Me");
  await berit.page.keyboard.press("Escape");
  await berit.page.getByRole("button", { name: "Discard" }).tap();
  await together(true);
});
