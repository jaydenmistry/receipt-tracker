import "server-only";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { enqueue } from "@/lib/jobs";
import { todayIso } from "@/lib/receipts/extract";
import { loadAllocations, loadCategoryTree, monthEnd, spentInCategory, type SpendScope } from "@/lib/spending";

export const ALERT_THRESHOLDS = [80, 100] as const;

export interface BudgetLine {
  id: string;
  categoryId: string | null;
  name: string;
  icon: string;
  color: string;
  amountCents: number;
  spentCents: number;
  pct: number;
}

/** Every budget with what's been spent against it in `month`. Overall budget first. */
export async function budgetLines(month: string, scope: SpendScope, ownerId?: string | null): Promise<BudgetLine[]> {
  const [budgets, tree, allocs] = await Promise.all([
    db.select().from(schema.budgets).orderBy(asc(schema.budgets.createdAt)),
    loadCategoryTree(),
    loadAllocations(scope, `${month}-01`, monthEnd(month), ownerId),
  ]);
  return budgets
    .map((b) => {
      const cat = b.categoryId ? tree.byId.get(b.categoryId) : null;
      const spent = spentInCategory(allocs, b.categoryId, tree.top);
      return {
        id: b.id,
        categoryId: b.categoryId,
        name: cat?.name ?? "Everything",
        icon: cat?.icon ?? "receipt-text",
        color: cat?.color ?? "#0f766e",
        amountCents: b.amountCents,
        spentCents: spent,
        pct: b.amountCents > 0 ? Math.round((spent / b.amountCents) * 100) : 0,
      };
    })
    .sort((a, b) => (a.categoryId === null ? -1 : b.categoryId === null ? 1 : b.pct - a.pct));
}

/**
 * Worker job: alert the household once per budget, month and threshold
 * (80%, 100%). Only for the current month — filing last year's receipts
 * shouldn't buzz anyone's phone.
 */
export async function runBudgetCheck(month: string): Promise<void> {
  if (month !== todayIso().slice(0, 7)) return;
  const lines = await budgetLines(month, { household: true });
  for (const line of lines) {
    const crossed = ALERT_THRESHOLDS.filter((t) => line.pct >= t);
    const highest = crossed[crossed.length - 1];
    if (highest === undefined) continue;
    // Record every crossed threshold, but only announce the highest new one.
    const inserted = await db
      .insert(schema.budgetAlerts)
      .values(crossed.map((threshold) => ({ budgetId: line.id, month, threshold })))
      .onConflictDoNothing()
      .returning({ threshold: schema.budgetAlerts.threshold });
    if (!inserted.some((i) => i.threshold === highest)) continue;
    await enqueue("notify", {
      kind: "budget_alert",
      budgetName: line.name,
      month,
      threshold: highest,
      spentCents: line.spentCents,
      amountCents: line.amountCents,
    });
  }
}

export async function setBudget(categoryId: string | null, amountCents: number | null): Promise<void> {
  const where = categoryId ? eq(schema.budgets.categoryId, categoryId) : undefined;
  const existing = await db.query.budgets.findFirst({ where: where ?? ((b, { isNull }) => isNull(b.categoryId)) });
  if (amountCents === null || amountCents <= 0) {
    if (existing) await db.delete(schema.budgets).where(eq(schema.budgets.id, existing.id));
    return;
  }
  if (existing) await db.update(schema.budgets).set({ amountCents, updatedAt: new Date() }).where(eq(schema.budgets.id, existing.id));
  else await db.insert(schema.budgets).values({ categoryId, amountCents });
}
