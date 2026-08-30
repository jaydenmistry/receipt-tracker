import { eq, like } from "drizzle-orm";
import { db, getPool, schema } from "@/lib/db";
import { merchantKey } from "@/lib/merchants";
import { addDays, addMonths } from "@/lib/receipts/derive";
import { todayIso } from "@/lib/receipts/extract";

/**
 * Development only: fill the database with six months of believable demo
 * receipts (no images) so the dashboard and budgets have something to show.
 *   npm run dev:seed            add demo data
 *   npm run dev:seed -- --clear remove it again
 */

if (process.env.NODE_ENV === "production") {
  console.error("dev-seed refuses to run in production");
  process.exit(1);
}

const TAG = "[demo]";

let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const between = (lo: number, hi: number) => Math.round(lo + rand() * (hi - lo));

interface Spec {
  merchant: string;
  category: string;
  cents: number;
  date: string;
  /** Sales tax already included in cents. */
  salesTax?: number;
  taxType?: string;
  items?: { d: string; cat: string; cents: number; tax?: string; warrantyMonths?: number }[];
  returnBy?: string;
}

async function main() {
  if (process.argv.includes("--clear")) {
    const n = await db.update(schema.receipts).set({ deletedAt: new Date() }).where(like(schema.receipts.notes, `${TAG}%`)).returning({ id: schema.receipts.id });
    await db.delete(schema.recurringSeries);
    console.log(`removed ${n.length} demo receipts`);
    return;
  }
  const users = await db.select().from(schema.user).where(eq(schema.user.disabled, false));
  if (!users.length) throw new Error("create a user first (npm run cli -- create-invite …)");
  const cats = new Map((await db.select().from(schema.categories)).map((c) => [c.slug, c.id]));
  const cat = (slug: string) => {
    const id = cats.get(slug);
    if (!id) throw new Error(`no category ${slug}`);
    return id;
  };

  const today = todayIso();
  const start = addMonths(`${today.slice(0, 7)}-01`, -5);
  const specs: Spec[] = [];
  for (let d = start; d <= today; d = addDays(d, 1)) {
    const day = Number(d.slice(8, 10));
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (dow === 6) specs.push({ merchant: rand() > 0.4 ? "Kroger" : "Trader Joe's", category: "groceries", cents: between(6_500, 17_500), date: d });
    if (dow === 3 && rand() > 0.5) specs.push({ merchant: "Chipotle", category: "dining-fast-food", cents: between(1_800, 4_200), date: d });
    if (rand() > 0.85) specs.push({ merchant: "Dancing Goats Coffee", category: "dining-coffee", cents: between(450, 1_400), date: d });
    if (dow === 5 && rand() > 0.6) specs.push({ merchant: "Ponce City Tavern", category: "dining-restaurants", cents: between(4_500, 12_000), date: d });
    if (day % 11 === 3) specs.push({ merchant: "Shell", category: "gas", cents: between(3_800, 6_200), date: d });
    if (day === 5) specs.push({ merchant: "Netflix", category: "subscriptions", cents: 1_549, date: d });
    if (day === 12) specs.push({ merchant: "Spotify", category: "subscriptions", cents: 1_199, date: d });
    if (day === 18) specs.push({ merchant: "Georgia Power", category: "utilities-energy", cents: between(9_000, 16_500), date: d });
    if (day === 21) specs.push({ merchant: "Xfinity", category: "utilities-internet", cents: 8_000, date: d });
    if (day === 9 && rand() > 0.3) {
      specs.push({
        merchant: "CVS Pharmacy",
        category: "medical-pharmacy",
        cents: between(1_500, 4_800),
        date: d,
        taxType: "medical",
      });
    }
    if (day === 15 || day === 28) {
      const groceries = between(3_000, 7_000);
      const household = between(1_500, 4_000);
      const salesTax = Math.round(household * 0.08);
      specs.push({
        merchant: "Target",
        category: "household",
        cents: groceries + household + salesTax,
        salesTax,
        date: d,
        items: [
          { d: "GOOD&GATHER MILK", cat: "groceries", cents: Math.round(groceries * 0.4) },
          { d: "GOOD&GATHER EGGS", cat: "groceries", cents: Math.round(groceries * 0.6) },
          { d: "UP&UP PAPER TOWELS", cat: "household", cents: household },
        ],
        returnBy: addDays(d, 90),
      });
    }
  }
  // A recent electronics purchase so returns/warranties have something to show.
  const tech = addDays(today, -20);
  specs.push({
    merchant: "Best Buy",
    category: "electronics",
    cents: 26_999,
    date: tech,
    returnBy: addDays(tech, 30),
    items: [{ d: "SONY WH-1000XM6 HEADPHONES", cat: "electronics", cents: 24_999, warrantyMonths: 12 }],
  });

  let n = 0;
  for (const s of specs) {
    const owner = users[n % users.length]!;
    const key = merchantKey(s.merchant);
    await db.insert(schema.merchants).values({ name: s.merchant, key }).onConflictDoNothing();
    const m = await db.query.merchants.findFirst({ where: eq(schema.merchants.key, key) });
    const [r] = await db
      .insert(schema.receipts)
      .values({
        status: "filed",
        source: "manual",
        uploadedById: owner.id,
        ownerId: owner.id,
        merchantId: m!.id,
        merchantName: s.merchant,
        purchaseDate: s.date,
        totalCents: s.cents,
        subtotalCents: s.salesTax !== undefined ? s.cents - s.salesTax : null,
        taxCents: s.salesTax ?? null,
        categoryId: cat(s.category),
        taxType: s.taxType ?? null,
        returnBy: s.returnBy ?? null,
        notes: `${TAG} seeded`,
        extractionSource: "manual",
        searchText: `${s.merchant} ${s.items?.map((i) => i.d).join(" ") ?? ""}`,
      })
      .returning();
    if (s.items) {
      const items = await db
        .insert(schema.lineItems)
        .values(s.items.map((it, i) => ({ receiptId: r!.id, position: i, description: it.d, totalCents: it.cents, categoryId: cat(it.cat), taxType: it.tax ?? null, isWarrantyCandidate: Boolean(it.warrantyMonths) })))
        .returning();
      for (const [i, it] of s.items.entries()) {
        if (!it.warrantyMonths) continue;
        await db.insert(schema.warranties).values({
          receiptId: r!.id,
          lineItemId: items[i]!.id,
          itemName: "Sony WH-1000XM6 headphones",
          purchaseDate: s.date,
          returnBy: s.returnBy ?? null,
          warrantyUntil: addMonths(s.date, it.warrantyMonths),
        });
      }
    }
    n += 1;
  }

  // Some budgets to measure against.
  const budgets: [string | null, number][] = [
    [null, 350_000],
    ["groceries", 120_000],
    ["dining", 45_000],
    ["subscriptions", 5_000],
    ["auto", 20_000],
  ];
  for (const [slug, amount] of budgets) {
    const categoryId = slug ? cat(slug) : null;
    const existing = await db.query.budgets.findFirst({ where: categoryId ? eq(schema.budgets.categoryId, categoryId) : (b, { isNull }) => isNull(b.categoryId) });
    if (!existing) await db.insert(schema.budgets).values({ categoryId, amountCents: amount });
  }
  console.log(`seeded ${n} demo receipts for ${users.length} people`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => getPool().end());

