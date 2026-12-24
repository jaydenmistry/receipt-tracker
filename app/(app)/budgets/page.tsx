import { asc } from "drizzle-orm";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { MeterList } from "@/components/charts/MeterList";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { formatDate, formatMonth, money } from "@/lib/format";
import { todayIso } from "@/lib/receipts/extract";
import { requireUser } from "@/lib/session";
import { loadAllocations, loadCategoryTree, monthEnd, shiftMonth, spentInCategory, sumBy } from "@/lib/spending";
import { monthlyCost, type Cadence } from "@/lib/spending/recurring";
import { AddBudget, BudgetEdit, DismissSeries } from "./BudgetControls";

export const metadata = { title: "Budgets" };

type SP = Record<string, string | string[] | undefined>;
const CADENCE: Record<string, string> = { weekly: "Weekly", monthly: "Monthly", quarterly: "Every 3 months", yearly: "Yearly" };

export default async function BudgetsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const thisMonth = todayIso().slice(0, 7);
  const raw = typeof sp.month === "string" ? sp.month : "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) && raw <= thisMonth ? raw : thisMonth;
  const editable = user.role !== "viewer";

  const [allocs, tree, budgets, series] = await Promise.all([
    loadAllocations({ viewerId: user.id }, `${month}-01`, monthEnd(month)),
    loadCategoryTree(),
    db.select().from(schema.budgets),
    db.select().from(schema.recurringSeries).orderBy(asc(schema.recurringSeries.merchantName)),
  ]);

  const total = allocs.reduce((s, a) => s + a.cents, 0);
  const overall = budgets.find((b) => b.categoryId === null) ?? null;
  const catBudgets = budgets
    .filter((b) => b.categoryId)
    .map((b) => {
      const c = tree.byId.get(b.categoryId!);
      return { budget: b, cat: c, spent: spentInCategory(allocs, b.categoryId, tree.top) };
    })
    .filter((x) => x.cat)
    .sort((a, b) => b.spent / b.budget.amountCents - a.spent / a.budget.amountCents);
  const budgetedIds = new Set(budgets.map((b) => b.categoryId));
  const unbudgeted = [...sumBy(allocs, (a) => tree.top(a.categoryId)).entries()]
    .filter(([id, cents]) => !budgetedIds.has(id) && cents > 0)
    .map(([id, cents]) => ({ id, cents, cat: id ? tree.byId.get(id) : null }))
    .sort((a, b) => b.cents - a.cents);
  const budgetTotal = catBudgets.reduce((s, x) => s + x.budget.amountCents, 0);
  const monthLabel = formatMonth(month);
  const topLevel = tree.cats.filter((c) => !c.parentId && !c.archived && !budgetedIds.has(c.id)).sort((a, b) => a.sortOrder - b.sortOrder);

  const active = series.filter((s) => !s.dismissed);
  const hidden = series.filter((s) => s.dismissed);
  const subsMonthly = active.filter((s) => s.isSubscription).reduce((s, x) => s + monthlyCost({ cadence: x.cadence as Cadence, avgAmountCents: x.avgAmountCents }), 0);

  return (
    <>
      <PageHeader title="Budgets" back={{ href: "/more", label: "More" }} />
      <PageBody className="space-y-4">
        <nav className="flex items-center gap-1" aria-label="Month">
          <Link href={`/budgets?month=${shiftMonth(month, -1)}`} className="btn-ghost min-h-11 min-w-11 px-2" aria-label="Previous month">
            <ChevronLeft size={20} />
          </Link>
          <span className="min-w-36 text-center font-semibold">{formatMonth(month)}</span>
          {month < thisMonth ? (
            <Link href={month === shiftMonth(thisMonth, -1) ? "/budgets" : `/budgets?month=${shiftMonth(month, 1)}`} className="btn-ghost min-h-11 min-w-11 px-2" aria-label="Next month">
              <ChevronRight size={20} />
            </Link>
          ) : (
            // Its place is kept, so nothing moves from month to month.
            <span className="inline-flex min-w-11 justify-center text-ink-3/50" aria-hidden>
              <ChevronRight size={20} />
            </span>
          )}
        </nav>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <section className="card p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">Overall</h2>
                {editable && <BudgetEdit categoryId={null} cents={overall?.amountCents ?? null} label="overall" spent={total} monthLabel={monthLabel} />}
              </div>
              {overall ? (
                <MeterList rows={[{ key: "all", name: "Everything", icon: "receipt-text", color: "var(--color-accent)", cents: total, budgetCents: overall.amountCents }]} emptyText="" />
              ) : (
                <p className="text-callout text-ink-2">
                  {money(total)} spent in {formatMonth(month)}. Set an overall budget to see how the month is tracking.
                </p>
              )}
              {budgetTotal > 0 && overall && budgetTotal > overall.amountCents && (
                <p className="mt-3 text-footnote text-warn">Category budgets add up to {money(budgetTotal, { whole: true })}, more than the overall budget.</p>
              )}
            </section>

            <section className="card p-4">
              <h2 className="mb-3 font-semibold">By category</h2>
              {catBudgets.length === 0 && <p className="mb-3 text-callout text-ink-3">No category budgets yet.</p>}
              <MeterList
                rows={catBudgets.map(({ budget, cat, spent }) => ({
                  key: budget.id,
                  name: cat!.name,
                  icon: cat!.icon,
                  color: cat!.color,
                  cents: spent,
                  budgetCents: budget.amountCents,
                  href: `/receipts?category=${cat!.id}&from=${month}-01&to=${monthEnd(month)}`,
                  aside: editable ? <BudgetEdit compact categoryId={cat!.id} cents={budget.amountCents} label={cat!.name} spent={spent} monthLabel={monthLabel} /> : undefined,
                }))}
                emptyText=""
              />
              {editable && topLevel.length > 0 && (
                <AddBudget
                  monthLabel={monthLabel}
                  categories={topLevel.map((c) => ({ categoryId: c.id, label: c.name, cents: null, spent: spentInCategory(allocs, c.id, tree.top), icon: c.icon, color: c.color }))}
                />
              )}
            </section>
          </div>

          <div className="space-y-4">
            {unbudgeted.length > 0 && (
              <section className="card p-4">
                <h2 className="mb-1 font-semibold">Spending without a budget</h2>
                <p className="mb-3 text-callout text-ink-2">This month, in categories with no limit set.</p>
                <ul className="divide-y divide-line">
                  {unbudgeted.map((u) => (
                    <li key={u.id ?? "none"} className="flex flex-wrap items-center gap-2 py-2">
                      <span className="min-w-0 flex-1 truncate text-callout">{u.cat?.name ?? "Uncategorized"}</span>
                      <span className="tnum font-medium">{money(u.cents, { whole: true })}</span>
                      {!u.id && (
                        <Link href={`/receipts?category=none&from=${month}-01&to=${monthEnd(month)}`} data-nav="forward" className="pressable -my-2 flex min-h-11 shrink-0 items-center rounded-lg px-2 text-callout font-medium text-accent">
                          Sort these
                        </Link>
                      )}
                      {editable && u.id && <BudgetEdit categoryId={u.id} cents={null} label={u.cat?.name ?? ""} spent={u.cents} monthLabel={monthLabel} />}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section id="recurring" className="card scroll-mt-6 p-4">
              <h2 className="mb-1 font-semibold">Recurring &amp; subscriptions</h2>
              <p className="mb-3 text-callout text-ink-2">Found automatically from shared receipts that repeat on a schedule.</p>
              {active.length === 0 ? (
                <p className="py-2 text-callout text-ink-3">Nothing recurring spotted yet. It takes about three charges to notice one.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {active.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 text-callout">
                          <span className="truncate">{s.merchantName}</span>
                          {s.isSubscription && <span className="chip bg-accent-soft text-accent">Subscription</span>}
                        </p>
                        <p className="text-footnote text-ink-2">
                          {CADENCE[s.cadence] ?? s.cadence} · next around {formatDate(s.nextExpected)}
                        </p>
                      </div>
                      <span className="tnum shrink-0 text-right text-callout font-medium">
                        {s.isSubscription ? "" : "~"}
                        {money(s.avgAmountCents)}
                      </span>
                      {editable && <DismissSeries id={s.id} dismissed={false} />}
                    </li>
                  ))}
                </ul>
              )}
              {subsMonthly > 0 && (
                <div className="mt-2 flex items-center justify-between rounded-xl bg-surface-2 px-3 py-2.5 text-callout">
                  <span className="text-ink-2">Subscriptions add up to</span>
                  <span className="tnum font-medium">{money(subsMonthly)}/mo</span>
                </div>
              )}
              {hidden.length > 0 && (
                <details className="mt-2 text-callout">
                  <summary className="cursor-pointer text-ink-2">Hidden ({hidden.length})</summary>
                  <ul className="mt-1 divide-y divide-line">
                    {hidden.map((s) => (
                      <li key={s.id} className="flex items-center justify-between py-1.5 text-ink-2">
                        {s.merchantName}
                        {editable && <DismissSeries id={s.id} dismissed />}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          </div>
        </div>
      </PageBody>
    </>
  );
}
