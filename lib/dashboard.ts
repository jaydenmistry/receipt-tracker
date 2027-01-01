import "server-only";
import { and, asc, eq, gte, lte, not } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays } from "@/lib/receipts/derive";
import { todayIso } from "@/lib/receipts/extract";
import { wentBack } from "@/lib/returns";
import { visibleTo } from "@/lib/receipts/access";
import { openReturns } from "@/lib/send-backs";
import { loadAllocations, loadCategoryTree, monthEnd, monthsBetween, shiftMonth, spentInCategory, sumBy } from "@/lib/spending";
import { monthlyCost, type Cadence } from "@/lib/spending/recurring";

export interface CategorySpend {
  id: string | null;
  name: string;
  icon: string;
  color: string;
  cents: number;
  budgetCents: number | null;
}

export async function dashboardData(userId: string, month: string, ownerId: string | null) {
  const today = todayIso();
  const isCurrent = month === today.slice(0, 7);
  const first = shiftMonth(month, -5);
  const prev = shiftMonth(month, -1);

  const [allocs, tree, budgets] = await Promise.all([
    loadAllocations({ viewerId: userId }, `${first}-01`, monthEnd(month), ownerId),
    loadCategoryTree(),
    db.select().from(schema.budgets),
  ]);

  const inMonth = allocs.filter((a) => a.date.startsWith(month));
  const spent = inMonth.reduce((s, a) => s + a.cents, 0);
  // Like for like: this month so far vs last month up to the same day.
  const cutoff = isCurrent ? today.slice(8, 10) : "31";
  const prevSpent = allocs.filter((a) => a.date.startsWith(prev) && a.date.slice(8, 10) <= cutoff).reduce((s, a) => s + a.cents, 0);

  const trend = monthsBetween(first, month).map((m) => ({ month: m, cents: allocs.filter((a) => a.date.startsWith(m)).reduce((s, a) => s + a.cents, 0) }));

  // The overall budget is the one with no category. It isn't a budget for spending that has none.
  const budgetByCat = new Map(budgets.map((b) => [b.categoryId, b.amountCents]));
  const byTop = sumBy(inMonth, (a) => tree.top(a.categoryId));
  const categories: CategorySpend[] = [...byTop.entries()]
    .filter(([, cents]) => cents !== 0)
    .map(([id, cents]) => {
      const c = id ? tree.byId.get(id) : null;
      return { id, name: c?.name ?? "Uncategorized", icon: c?.icon ?? "tag", color: c?.color ?? "#64748b", cents, budgetCents: id ? (budgetByCat.get(id) ?? null) : null };
    })
    .sort((a, b) => b.cents - a.cents);
  // Budgeted categories with nothing spent yet still belong on the list.
  for (const b of budgets) {
    if (b.categoryId && !byTop.has(b.categoryId)) {
      const c = tree.byId.get(b.categoryId);
      if (c) categories.push({ id: c.id, name: c.name, icon: c.icon, color: c.color, cents: spentInCategory(inMonth, c.id, tree.top), budgetCents: b.amountCents });
    }
  }

  const byPerson = sumBy(inMonth, (a) => a.ownerId);
  const overallBudget = budgetByCat.get(null) ?? null;
  const receiptCount = new Set(inMonth.map((a) => a.receiptId)).size;

  return { month, isCurrent, spent, prev, prevSpent, trend, categories, byPerson, overallBudget, receiptCount, today };
}

export async function upcoming(userId: string) {
  const today = todayIso();
  const w = schema.warranties;
  const r = schema.receipts;
  const rows = await db
    .select({
      id: w.id,
      receiptId: w.receiptId,
      itemName: w.itemName,
      returnBy: w.returnBy,
      warrantyUntil: w.warrantyUntil,
      returnClosedAt: w.returnClosedAt,
      merchant: r.merchantName,
    })
    .from(w)
    .innerJoin(r, eq(r.id, w.receiptId))
    .where(and(eq(w.status, "active"), visibleTo(userId), not(wentBack)));

  const items: { key: string; href: string; title: string; detail: string; /** Empty: the slip doesn't say. */ date: string | null; kind: "return" | "warranty" | "send" }[] = [];
  for (const x of rows) {
    if (x.returnBy && !x.returnClosedAt && x.returnBy >= today && x.returnBy <= addDays(today, 14)) {
      items.push({ key: `r-${x.id}`, href: `/receipts/${x.receiptId}`, title: x.itemName, detail: `Return to ${x.merchant ?? "store"}`, date: x.returnBy, kind: "return" });
    }
    if (x.warrantyUntil && x.warrantyUntil >= today && x.warrantyUntil <= addDays(today, 60)) {
      items.push({ key: `w-${x.id}`, href: `/receipts/${x.receiptId}`, title: x.itemName, detail: "Warranty ends", date: x.warrantyUntil, kind: "warranty" });
    }
  }

  // Packed and waiting by the door, however far off the last day is.
  const returns = await openReturns(userId);
  for (const x of returns) {
    if (x.stage === "to_drop" && !x.asks) items.push({ key: `s-${x.id}`, href: `/returns/${x.id}`, title: x.title, detail: x.takeTo ? `Take it to ${x.takeTo}` : `Send it back${x.store ? ` to ${x.store}` : ""}`, date: x.sendBy, kind: "send" });
  }

  const series = await db
    .select()
    .from(schema.recurringSeries)
    .where(and(eq(schema.recurringSeries.dismissed, false), gte(schema.recurringSeries.nextExpected, today), lte(schema.recurringSeries.nextExpected, addDays(today, 10))))
    .orderBy(asc(schema.recurringSeries.nextExpected));
  return {
    items: items.sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999")).slice(0, 6),
    /** Returns with something to answer: has the refund come? */
    asking: returns.filter((x) => x.asks),
    charges: series.map((s) => ({ id: s.id, name: s.merchantName, date: s.nextExpected!, cents: s.avgAmountCents, subscription: s.isSubscription })),
  };
}

export async function subscriptionsMonthly(): Promise<{ cents: number; count: number }> {
  const series = await db.select().from(schema.recurringSeries).where(and(eq(schema.recurringSeries.dismissed, false), eq(schema.recurringSeries.isSubscription, true)));
  return { cents: series.reduce((s, x) => s + monthlyCost({ cadence: x.cadence as Cadence, avgAmountCents: x.avgAmountCents }), 0), count: series.length };
}

export async function hasAnyReceipts(userId: string): Promise<boolean> {
  const rows = await db.select({ id: schema.receipts.id }).from(schema.receipts).where(visibleTo(userId)).limit(1);
  return rows.length > 0;
}
