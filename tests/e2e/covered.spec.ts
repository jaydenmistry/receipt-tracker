import type { BrowserContext, Page } from "playwright/test";
import sharp from "sharp";
import { added, expect, joinAs, sheet, sql, swipe, test, toast } from "./helpers";

test.describe.configure({ mode: "serial" });

/** Liv's parents, Runa and Odin, pay together and cover most of what she buys. Nils and Kaia are friends of hers. */
type Someone = { context: BrowserContext; page: Page };
let liv: Someone;
let runa: Someone;
let odin: Someone;
const EMAILS = "('liv@example.com', 'runa@example.com', 'odin@example.com')";
const PARENTS = ["odin@example.com", "runa@example.com"];
const id = async (email: string) => (await sql<{ id: string }>(`select id from "user" where email = $1`, [email]))[0]!.id;

test.beforeAll(async ({ browser }) => {
  liv = await joinAs(browser, "Liv Falk", "liv@example.com", "203.0.113.199");
  runa = await joinAs(browser, "Runa Falk", "runa@example.com", "203.0.113.200");
  odin = await joinAs(browser, "Odin Falk", "odin@example.com", "203.0.113.201");
  await sql(`with g as (insert into settle_groups (name) values ('The Falks') returning id) update "user" set settle_group_id = g.id from g where email in ('runa@example.com', 'odin@example.com')`);
  await sql(`insert into contacts (name, household, added_by_id) select n, false, id from "user", unnest(array['Nils Dahl', 'Kaia Ness']) n where email = 'liv@example.com'`);
});
test.afterAll(async () => {
  await sql("delete from bank_accounts where name in ('Liv Visa', 'Runa Visa')");
  await sql(`delete from receipts where uploaded_by_id in (select id from "user" where email in ${EMAILS})`);
  await sql("delete from contacts where name in ('Nils Dahl', 'Kaia Ness')");
  await sql("delete from settle_groups where name = 'The Falks'");
  // Out of everyone else's lists.
  await sql(`update "user" set disabled = true where email in ${EMAILS}`);
  for (const x of [liv, runa, odin]) await x.context.close();
});

let shade = 60;
const photo = () => sharp({ create: { width: 600, height: 900, channels: 3, background: { r: (shade += 7), g: 150, b: 210 } } }).jpeg().toBuffer();
const chip = (p: Page, name: string, group = "Who’s it for?") => sheet(p).getByRole("group", { name: group, exact: true }).getByRole("button", { name, exact: true });
const cover = (p: Page, name = "The Falks cover it") => p.getByRole("switch", { name, exact: true });
const forRow = (p: Page) => p.getByRole("button", { name: /^For/ });
const shot = (p: Page, name: string) => p.waitForTimeout(400).then(() => p.screenshot({ path: `data/e2e/shots/${name}.png` }));

async function photograph(p: Page) {
  await p.goto("/scan");
  await p.locator("input[capture]").first().setInputFiles({ name: "r.jpg", mimeType: "image/jpeg", buffer: await photo() });
  await expect(sheet(p)).toBeVisible();
}
async function saveIt(p: Page) {
  await sheet(p).getByRole("button", { name: "Save receipt" }).tap();
  await added(p);
}
interface State extends Record<string, unknown> {
  id: string;
  mode: string | null;
  owner: string;
  payer: string | null;
  said: boolean;
  who: string[];
  covered: string[];
}
const SELECT = `select r.id, r.split_mode mode, o.email owner, p.email payer, r.split_at is not null said,
    array(select coalesce(u.email, c.name) from receipt_shares s left join "user" u on u.id = s.user_id left join contacts c on c.id = s.contact_id where s.receipt_id = r.id order by s.position) who,
    array(select u.email from receipt_shares s, unnest(s.covered_by) w join "user" u on 'u:' || u.id = w where s.receipt_id = r.id order by u.email) covered
  from receipts r left join "user" o on o.id = r.owner_id left join "user" p on p.id = r.paid_by_id`;
const latest = async () => (await sql<State>(`${SELECT} where r.uploaded_by_id = (select id from "user" where email = 'liv@example.com') order by r.created_at desc limit 1`))[0]!;
const state = async (id: string) => (await sql<State>(`${SELECT} where r.id = $1`, [id]))[0]!;
/** As if it had been read. */
const read = (id: string, store: string, cents: number) => sql("update receipts set status = 'filed', merchant_name = $2, total_cents = $3, purchase_date = current_date, extracted_at = now() where id = $1", [id, store, cents]);
const covered = { mode: "even", owner: "liv@example.com", payer: "liv@example.com", who: ["liv@example.com"], covered: PARENTS };
const justHers = { mode: null, owner: "liv@example.com", payer: null, who: [], covered: [] };
async function owes(p: Page, name: RegExp, amount: string | null) {
  await p.goto("/payback");
  await expect(p.getByRole("heading", { level: 1, name: "Paying back" })).toBeVisible();
  if (amount) await expect(p.getByRole("link", { name })).toContainText(amount);
  else await expect(p.getByRole("link", { name })).toHaveCount(0);
}

let books: string;

test("someone picks who covers their things, and their receipts start out that way", async () => {
  const p = liv.page;
  await p.goto("/payback/people");
  const by = p.getByLabel("Covered by");
  await expect(by.locator("option:checked")).toHaveText("Nobody");
  // Nobody outside the household.
  await expect(by.locator("option", { hasText: "Nils" })).toHaveCount(0);
  await by.selectOption({ label: "The Falks" });
  await expect(p.getByText("Your receipts start out covered by The Falks.")).toBeVisible();
  await shot(p, "covered-setting");
  await expect.poll(async () => (await sql(`select 1 from "user" u join settle_groups g on u.covered_by = 'g:' || g.id where u.email = 'liv@example.com'`)).length).toBe(1);

  await photograph(p);
  await expect(chip(p, "Me")).toHaveAttribute("aria-pressed", "true");
  await expect(cover(p)).toBeChecked();
  await expect(sheet(p)).toContainText("They’ll owe you for it");
  await expect(sheet(p).getByLabel("Paid by").locator("option:checked")).toHaveText("Me");
  await shot(p, "covered-add");
  await saveIt(p);
  const r = await latest();
  expect(r).toMatchObject({ ...covered, said: false });
  books = r.id;

  await read(books, "Campus Books", 2461);
  await owes(p, /The Falks owe you/, "$24.61");
  await owes(runa.page, /You owe Liv/, "$24.61");
  // They didn't buy any books, so it says whose they are.
  await runa.page.getByRole("link", { name: /You owe Liv/ }).tap();
  await expect(runa.page.getByRole("link", { name: /Campus Books/ })).toContainText("for Liv");
  await shot(runa.page, "covered-owed");
  await p.goto(`/receipts/${books}`);
  await expect(forRow(p)).toHaveText(/Me.*The Falks cover it/);
  await shot(p, "covered-receipt");
  await runa.page.goto(`/receipts/${books}`);
  await expect(forRow(runa.page)).toHaveText(/Liv Falk.*We cover it/);
  // It counts as their spending, so it's on their lists. It was still for her.
  for (const email of ["runa@example.com", "liv@example.com"]) {
    await p.goto(`/receipts?person=${await id(email)}`);
    await expect(p.getByRole("link", { name: /Campus Books/ })).toBeVisible();
  }
});

test("what arrives without anyone being asked is covered too, and nobody else's receipts are", async ({ page }) => {
  const post = async (who: Someone, fields: Record<string, string>) => {
    const res = await who.context.request.post("/api/receipts", { headers: { origin: "http://localhost:3200" }, multipart: { files: { name: "p.jpg", mimeType: "image/jpeg", buffer: await photo() }, ...fields } });
    return res.ok() ? state(((await res.json()) as { receipts: { id: string }[] }).receipts[0]!.id) : res.status();
  };
  const [me, mom, dad] = [await id("liv@example.com"), await id("runa@example.com"), await id("odin@example.com")];
  expect(await post(liv, {})).toMatchObject({ ...covered, said: false });
  expect(await post(liv, { visibility: "private" })).toMatchObject({ ...justHers, said: false });
  expect(await post(liv, { forWho: `u:${me}`, assumed: "1", visibility: "private" })).toMatchObject({ ...justHers, said: false });
  // Theirs aren't, though she could cover them.
  expect(await post(runa, {})).toMatchObject({ mode: "even", payer: null, covered: [] });
  // Bought for them: nothing of hers to cover.
  expect(await post(liv, { forWho: `u:${mom},u:${dad}`, coveredBy: `u:${mom}` })).toMatchObject({ payer: "liv@example.com", covered: [], who: expect.arrayContaining(PARENTS) as string[] });
  // A friend can't cover it, and neither can she herself.
  const [friend] = await sql<{ id: string }>("select id from contacts where name = 'Nils Dahl'");
  expect(await post(liv, { forWho: `u:${me}`, coveredBy: `c:${friend!.id}` })).toBe(400);
  expect(await post(liv, { forWho: `u:${me}`, coveredBy: `u:${me}` })).toBe(400);
  // Private and covered anyway, because she said so: they can see what they owe for. Nobody else can.
  const secret = (await post(liv, { forWho: `u:${me}`, coveredBy: `u:${mom},u:${dad}`, visibility: "private" })) as State;
  expect(secret).toMatchObject({ ...covered, said: true });
  expect((await runa.page.request.get(`/receipts/${secret.id}`)).status()).toBe(200);
  expect((await page.request.get(`/receipts/${secret.id}`)).status()).toBe(404);
  await sql(`delete from receipts where uploaded_by_id = $1 and id <> $2 or uploaded_by_id = $3`, [me, books, mom]);
});

test("she pays for something herself, or they already did", async () => {
  const p = liv.page;
  await photograph(p);
  await cover(p).tap();
  await expect(cover(p)).not.toBeChecked();
  await expect(sheet(p)).toContainText("You pay for it yourself");
  await expect(sheet(p).getByLabel("Paid by")).toHaveCount(0);
  await saveIt(p);
  const own = await latest();
  expect(own).toMatchObject({ ...justHers, said: true });

  // The next one of the pile is hers too, until she leaves the page.
  await p.locator("input[capture]").first().setInputFiles({ name: "r.jpg", mimeType: "image/jpeg", buffer: await photo() });
  await expect(cover(p)).not.toBeChecked();
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Discard" }).tap();

  await photograph(p);
  await expect(cover(p)).toBeChecked();
  await sheet(p).getByLabel("Paid by").selectOption({ label: "Runa Falk" });
  await expect(sheet(p)).toContainText("Runa paid, so nobody owes for it");
  await shot(p, "covered-their-card");
  await saveIt(p);
  const theirs = await latest();
  expect(theirs).toMatchObject({ ...covered, payer: "runa@example.com", said: true });
  await read(own.id, "Own Coffee", 500);
  await read(theirs.id, "Their Card", 9900);
  await owes(p, /The Falks owe you/, "$24.61");
  await sql("delete from receipts where id in ($1, $2)", [own.id, theirs.id]);
});

test("in a split with friends they cover her part and nothing else", async () => {
  const p = liv.page;
  await photograph(p);
  await sheet(p).getByRole("button", { name: "Split it" }).tap();
  await chip(p, "Nils").tap();
  await chip(p, "Kaia").tap();
  await expect(sheet(p)).toContainText("Split evenly between 3 people.");
  await expect(cover(p, "The Falks cover my part")).toBeChecked();
  await shot(p, "covered-split");
  await saveIt(p);
  const dinner = await latest();
  expect(dinner).toMatchObject({ ...covered, who: ["liv@example.com", "Nils Dahl", "Kaia Ness"], said: true });
  await read(dinner.id, "Fjord Dinner", 6000);
  await owes(p, /The Falks owe you/, "$44.61"); // $20 of it, and the books
  await owes(p, /Nils owes you/, "$20.00");
  await owes(p, /Kaia owes you/, "$20.00");
  // What her friends owe her is none of their business.
  await owes(runa.page, /Nils|Kaia/, null);
  await owes(runa.page, /You owe Liv/, "$44.61");

  await p.goto(`/receipts/${dinner.id}`);
  await expect(forRow(p)).toHaveText(/Me.*The Falks cover it.*\$20\.00.*Nils/);
  await shot(p, "covered-split-receipt");
  await forRow(p).tap();
  const part = cover(p, "The Falks cover my part");
  await expect(part).toBeChecked();
  await expect(sheet(p)).toContainText("The Falks owe you $20.00. Nils owes you $20.00. Kaia owes you $20.00.");
  await shot(p, "covered-split-sheet");
  await part.tap();
  await expect(sheet(p)).not.toContainText("The Falks owe you");
  await part.tap();
  await sheet(p).getByRole("radio", { name: "Amounts" }).tap();
  await sheet(p).getByLabel("Nils", { exact: true }).fill("10");
  await sheet(p).getByLabel("Kaia", { exact: true }).fill("15");
  await expect(sheet(p)).toContainText("The Falks owe you $35.00. Nils owes you $10.00. Kaia owes you $15.00.");
  await part.tap();
  await sheet(p).getByRole("button", { name: "Save" }).tap();
  await expect(sheet(p)).toHaveCount(0);
  expect(await state(dinner.id)).toMatchObject({ mode: "amount", covered: [] });
  await owes(p, /The Falks owe you/, "$24.61");
  await sql("delete from receipts where id = $1", [dinner.id]);
});

test("a private receipt isn't covered, so a present for them stays a secret", async () => {
  const p = liv.page;
  // While adding.
  await photograph(p);
  await sheet(p).getByRole("switch", { name: "Private" }).tap();
  await expect(cover(p)).not.toBeChecked();
  await shot(p, "covered-private");
  await saveIt(p);
  const present = await latest();
  expect(present).toMatchObject({ ...justHers, said: false });
  await read(present.id, "Present Shop", 3000);

  // Afterwards, on the receipt.
  await p.goto(`/receipts/${books}`);
  await p.getByRole("button", { name: "Edit", exact: true }).tap();
  await expect(cover(p)).toBeChecked();
  await p.getByRole("switch", { name: "Private" }).tap();
  await expect(cover(p)).not.toBeChecked();
  await p.getByRole("button", { name: "Done" }).first().tap();
  await expect(forRow(p)).not.toHaveText(/cover/);
  expect(await state(books)).toMatchObject({ ...justHers, said: false });
  for (const receipt of [present.id, books]) expect((await runa.page.request.get(`/receipts/${receipt}`)).status()).toBe(404);
  await owes(runa.page, /You owe Liv/, null);

  // Shared later on, they still don't owe for it: it may have been for them.
  await p.goto(`/receipts/${present.id}`);
  await p.getByRole("button", { name: "Edit", exact: true }).tap();
  await p.getByRole("switch", { name: "Private" }).tap();
  await p.getByRole("button", { name: "Done" }).first().tap();
  await expect(p.getByRole("button", { name: "Edit", exact: true }).first()).toBeVisible();
  expect(await state(present.id)).toMatchObject({ ...justHers, said: false });
  await owes(runa.page, /You owe Liv/, null);
  await sql("delete from receipts where id = $1", [present.id]);
});

test("she says it's covered after all, and taking back a swipe leaves it exactly as it was", async () => {
  const p = liv.page;
  await p.goto(`/receipts/${books}`);
  await p.getByRole("button", { name: "Edit", exact: true }).tap();
  await p.getByRole("switch", { name: "Private" }).tap();
  await cover(p).tap();
  await expect(p.getByText("The Falks will owe you $24.61.")).toBeVisible();
  await shot(p, "covered-edit");
  await p.getByRole("button", { name: "Done" }).first().tap();
  await expect(forRow(p)).toHaveText(/The Falks cover it/);
  expect(await state(books)).toMatchObject({ ...covered, said: true });

  // As it started out, nobody asked: dragging it across makes it private and hers, Undo brings back both.
  await sql("update receipts set split_at = null where id = $1", [books]);
  await p.goto("/receipts?q=campus");
  const y = await p.getByRole("link", { name: /Campus Books/ }).boundingBox().then((b) => b!.y + b!.height / 2);
  await swipe(p, [100, y], [360, y], 14);
  await expect(toast(p)).toContainText("is private now");
  expect(await state(books)).toMatchObject({ ...justHers, said: false });
  await toast(p).getByRole("button", { name: "Undo" }).last().tap();
  await expect.poll(async () => (await state(books)).covered).toEqual(PARENTS);
  expect(await state(books)).toMatchObject({ ...covered, said: false });
});

test("a receipt made from her card's charge starts out covered as well", async () => {
  const p = liv.page;
  await sql(`with a as (insert into bank_accounts (kind, name, last4s, holder_id, added_by_id, visibility) select 'card', 'Liv Visa', '{6622}', id, id, 'household' from "user" where email = 'liv@example.com' returning id),
    i as (insert into bank_imports (account_id, from_date, to_date, added) select id, current_date - 3, current_date - 3, 1 from a returning id, account_id)
    insert into bank_charges (account_id, import_id, date, description, key, amount_cents, kind, fingerprint) select account_id, id, current_date - 3, 'HEATHER PRINTS', 'heatherprints', 1850, 'purchase', 'liv-prints' from i`);
  await p.goto("/bank");
  await p.getByRole("button", { name: /Heather Prints/i }).tap();
  await sheet(p).getByRole("button", { name: "Create receipt without a photo" }).tap();
  await expect(sheet(p).getByLabel("For").locator("option:checked")).toHaveText("Me");
  await expect(cover(p)).toBeChecked();
  await expect(sheet(p)).toContainText("The Falks will owe you $18.50. It’s your card.");
  await sheet(p).getByRole("switch", { name: "Private" }).tap();
  await expect(cover(p)).not.toBeChecked();
  await expect(sheet(p)).not.toContainText("will owe");
  await sheet(p).getByRole("switch", { name: "Private" }).tap();
  await shot(p, "covered-charge");
  await sheet(p).getByLabel("Category").selectOption({ index: 1 });
  await sheet(p).getByRole("button", { name: "Save" }).tap();
  await expect(toast(p)).toContainText("Added Heather Prints");
  const r = await latest();
  expect(r).toMatchObject({ ...covered, said: false });
  await owes(p, /The Falks owe you/, "$43.11");
  await sql("delete from receipts where id = $1", [r.id]);
});

test("once a card is named as one of theirs, nobody owes for what it paid", async () => {
  const p = liv.page;
  const res = await liv.context.request.post("/api/receipts", { headers: { origin: "http://localhost:3200" }, multipart: { files: { name: "p.jpg", mimeType: "image/jpeg", buffer: await photo() } } });
  const receipt = ((await res.json()) as { receipts: { id: string }[] }).receipts[0]!.id;
  await read(receipt, "Tram Tickets", 700);
  await sql("update receipts set card_last4 = '7733' where id = $1", [receipt]);
  await owes(p, /The Falks owe you/, "$31.61");
  await p.goto("/settings/cards");
  await p.getByRole("button", { name: /7733/ }).tap();
  await sheet(p).getByLabel("Name", { exact: true }).fill("Runa Visa");
  await sheet(p).getByLabel("Whose").selectOption({ label: "Runa Falk" });
  await sheet(p).getByRole("button", { name: "Save" }).tap();
  await expect(sheet(p)).toHaveCount(0);
  expect(await state(receipt)).toMatchObject({ ...covered, payer: "runa@example.com", said: false });
  await owes(p, /The Falks owe you/, "$24.61");
  // Taken off the list again, it's still what paid.
  await p.goto("/settings/cards");
  await p.getByRole("button", { name: /Runa Visa/ }).tap();
  await sheet(p).getByRole("button", { name: "Remove card" }).tap();
  await sheet(p).getByRole("alertdialog").getByRole("button", { name: "Remove" }).tap();
  await expect(p.getByRole("button", { name: /Runa Visa/ })).toHaveCount(0);
  await owes(p, /The Falks owe you/, "$24.61");
  await sql("delete from receipts where id = $1", [receipt]);
});

test("the money for a return goes back to them", async () => {
  const p = liv.page;
  const [store] = await sql<{ id: string }>("insert into merchants (key, name) values ('birchoutfitters', 'Birch Outfitters') on conflict (key) do update set name = excluded.name returning id");
  const make = async (days: number, cents: number, returned: boolean) => {
    const [r] = await sql<{ id: string }>(
      `insert into receipts (status, visibility, owner_id, uploaded_by_id, merchant_id, merchant_name, purchase_date, total_cents, review_reasons, category_id)
       select $4, 'household', id, id, $1, 'Birch Outfitters', current_date - $2::int, $3, $5, (select id from categories where parent_id is null limit 1) from "user" where email = 'liv@example.com' returning id`,
      [store!.id, days, cents, returned ? "needs_review" : "filed", returned ? ["low_confidence"] : []],
    );
    await sql("insert into line_items (receipt_id, position, description, total_cents, returned) values ($1, 0, 'RAIN JACKET', $2, $3)", [r!.id, cents, returned]);
    return r!.id;
  };
  const bought = await make(12, 4000, false);
  const [mom, dad] = [await id("runa@example.com"), await id("odin@example.com")];
  await sql("update receipts set split_mode = 'even', paid_by_id = owner_id where id = $1", [bought]);
  await sql("insert into receipt_shares (receipt_id, user_id, position, covered_by) select id, owner_id, 0, $2 from receipts where id = $1", [bought, [`u:${mom}`, `u:${dad}`]]);
  await owes(p, /The Falks owe you/, "$64.61");
  const back = await make(1, -4000, true);
  await p.goto(`/review?id=${back}`);
  await p.getByRole("button", { name: "Yes", exact: true }).tap();
  await expect(toast(p)).toContainText("Filed Birch Outfitters");
  await expect.poll(async () => (await state(back)).covered).toEqual(PARENTS);
  expect(await state(back)).toMatchObject({ ...covered, said: false });
  await owes(p, /The Falks owe you/, "$24.61");
  await sql("delete from receipts where id in ($1, $2)", [back, bought]);
});

test("if her parents stop paying together, each still owes their half, and nobody covers what's next", async () => {
  const p = liv.page;
  await p.goto("/payback/people");
  await p.getByRole("button", { name: /^The Falks/ }).tap();
  await sheet(p).getByRole("button", { name: "Stop paying together" }).tap();
  await expect(sheet(p)).toHaveCount(0);
  await expect(p.getByLabel("Covered by").locator("option:checked")).toHaveText("Nobody");
  expect(await sql(`select 1 from "user" where email = 'liv@example.com' and covered_by is null`)).toHaveLength(1);
  await owes(p, /Odin owes you/, "$12.3");
  await owes(p, /Runa owes you/, "$12.3");
  await photograph(p);
  await expect(cover(p)).toHaveCount(0);
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Discard" }).tap();
  await p.goto(`/receipts/${books}`);
  await expect(forRow(p)).toHaveText(/(Odin and Runa|Runa and Odin) cover it/);
});
