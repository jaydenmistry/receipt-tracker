import { ArrowDownRight, ArrowUpRight, Camera, ChevronRight, ClipboardCheck, HandCoins, Repeat, RotateCcw, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Badges";
import { MeterList } from "@/components/charts/MeterList";
import { MonthColumns } from "@/components/charts/MonthColumns";
import { BudgetRing, MonthHero } from "@/components/MonthHero";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { ReceiptListItem } from "@/components/ReceiptListItem";
import { dashboardData, hasAnyReceipts, subscriptionsMonthly, upcoming } from "@/lib/dashboard";
import { formatDate, formatMonth, money, plural, relativeDays } from "@/lib/format";
import { todayIso } from "@/lib/receipts/extract";
import { listReceipts, reviewCount } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { loadBalances, spenders } from "@/lib/split";
import { owesText } from "@/lib/split/statement";
import { monthEnd, shiftMonth } from "@/lib/spending/allocate";
import { standing } from "./returns/ReturnItem";

type SP = Record<string, string | string[] | undefined>;
/** Categories shown here; Budgets has them all. */
const TOP = 6;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function HomePage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const people = await spenders();
  const personParam = one(sp.person);
  const ownerId = people.some((p) => p.id === personParam) ? personParam : null;
  const monthParam = one(sp.month);

  const thisMonth = todayIso().slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) && monthParam <= thisMonth ? monthParam : thisMonth;

  const [d, soon, subs, recent, toReview, any, { mine }] = await Promise.all([
    dashboardData(user.id, month, ownerId),
    upcoming(user.id),
    subscriptionsMonthly(),
    listReceipts(user.id, ownerId ? { person: ownerId } : {}, 1, 5, "added"),
    user.role === "viewer" ? Promise.resolve(0) : reviewCount(user.id),
    hasAnyReceipts(user.id),
    loadBalances(user.id),
  ]);

  const href = (patch: { month?: string; person?: string | null }) => {
    const q = new URLSearchParams();
    const m = patch.month ?? month;
    const p = patch.person === undefined ? ownerId : patch.person;
    if (m !== d.today.slice(0, 7)) q.set("month", m);
    if (p) q.set("person", p);
    return q.size ? `/?${q}` : "/";
  };

  const owing = mine.filter((b) => b.net !== 0);
  const delta = d.spent - d.prevSpent;
  const firstName = user.name.split(" ")[0];
  const nextMonth = shiftMonth(month, 1);

  if (!any) {
    return (
      <PageBody className="pt-10">
        <div className="card mx-auto flex max-w-md flex-col items-center gap-4 px-6 py-12 text-center">
          <div className="flex size-16 items-center justify-center rounded-3xl bg-accent-soft text-accent">
            <Camera size={30} />
          </div>
          <h1 className="text-title">Welcome, {firstName}</h1>
          <p className="text-ink-2">Take a picture of your first receipt. We read it and file it, and this page fills up with where the money goes.</p>
          {user.role !== "viewer" && (
            <Link href="/scan" className="btn-primary">
              <Camera size={18} /> Add a receipt
            </Link>
          )}
        </div>
      </PageBody>
    );
  }

  const prevMonth = shiftMonth(month, -1);
  const budget = d.overallBudget && !ownerId ? d.overallBudget : null;
  const budgetPct = budget ? Math.round((d.spent / budget) * 100) : 0;

  return (
    <>
      <PageHeader title="Home" />
      <PageBody className="space-y-4">
        {people.length > 1 && (
          <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <div className="inline-flex gap-1 rounded-xl bg-surface-2 p-1" role="group" aria-label="Whose spending">
              <Link href={href({ person: null })} aria-current={!ownerId} className={`hit flex min-h-9 items-center rounded-lg px-3 text-callout font-medium ${!ownerId ? "bg-surface shadow-[var(--shadow-card)]" : "text-ink-2"}`}>
                Everyone
              </Link>
              {people.map((p) => (
                <Link
                  key={p.id}
                  href={href({ person: p.id })}
                  aria-current={ownerId === p.id}
                  className={`hit flex min-h-9 min-w-10 items-center justify-center gap-1.5 rounded-lg px-1.5 text-callout font-medium whitespace-nowrap sm:px-2.5 ${ownerId === p.id ? "bg-surface shadow-[var(--shadow-card)] max-sm:pr-2.5" : "text-ink-2"}`}
                >
                  <span aria-hidden className="flex">
                    <Avatar name={p.name} color={p.color} size={24} />
                  </span>
                  {/* A narrow phone fits everyone's letter, and the name of the one that's picked. */}
                  <span className={ownerId === p.id ? "" : "max-sm:sr-only"}>{p.id === user.id ? "Me" : p.short}</span>
                </Link>
              ))}
            </div>
          </div>
        )}

        {toReview > 0 && (
          <Link href="/review" data-nav="forward" className="flex min-h-12 items-center gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-callout text-warn hover:brightness-[0.98]">
            <ClipboardCheck size={18} aria-hidden />
            <span className="flex-1">{plural(toReview, "receipt")} to check</span>
            <ChevronRight size={18} aria-hidden />
          </Link>
        )}

        {user.role !== "viewer" && soon.asking.length > 0 && (
          <Link href={soon.asking.length === 1 ? `/returns/${soon.asking[0]!.id}` : "/returns"} data-nav="forward" className="flex min-h-12 items-center gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-callout text-warn hover:brightness-[0.98]">
            <RotateCcw size={18} className="shrink-0" aria-hidden />
            {soon.asking.length === 1 ? (
              <span className="min-w-0 flex-1">
                <span className="block">{standing(soon.asking[0]!, d.today).text}</span>
                <span className="block truncate text-footnote">{soon.asking[0]!.title}</span>
              </span>
            ) : (
              <span className="flex-1">{soon.asking.length} returns have a question</span>
            )}
            <ChevronRight size={18} className="shrink-0" aria-hidden />
          </Link>
        )}

        {owing.length > 0 && (
          <Link href="/payback" data-nav="forward" className="card flex min-h-12 items-center gap-3 px-4 py-3 text-callout hover:bg-surface-2">
            <HandCoins size={18} className="shrink-0 text-accent" aria-hidden />
            <span className="min-w-0 flex-1">
              {owing.slice(0, 2).map((b) => (
                <span key={b.other.party} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{owesText(b, true)}</span>
                  <span className="tnum shrink-0 font-medium">{money(Math.abs(b.net))}</span>
                </span>
              ))}
              {owing.length > 2 && <span className="text-footnote text-ink-2">and {owing.length - 2} more</span>}
            </span>
            <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
          </Link>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          {/* On a phone the two columns become one, in an order of its own: what was added last comes right after the month. */}
          <div className="contents lg:block lg:space-y-4">
            <MonthHero
              month={month}
              label={formatMonth(month)}
              prev={{ href: href({ month: prevMonth }), label: formatMonth(prevMonth) }}
              next={month < thisMonth ? { href: href({ month: nextMonth }), label: formatMonth(nextMonth) } : null}
            >
              <div className="flex items-end justify-between gap-4 pt-2">
                <div className="min-w-0">
                  <p className="text-callout text-ink-2">{d.isCurrent ? "Spent so far" : "Spent"}</p>
                  <p className="tnum mt-1 text-[2.75rem] leading-none font-semibold tracking-[-0.03em]">{money(d.spent, { whole: d.spent >= 100_000 })}</p>
                </div>
                {budget && (
                  <Link href="/budgets" className="relative shrink-0 rounded-full" aria-label={`${budgetPct}% of the ${money(budget, { whole: true })} monthly budget. Open budgets`}>
                    <BudgetRing spent={d.spent} budget={budget} />
                    <span className="tnum absolute inset-0 flex items-center justify-center text-footnote font-semibold" aria-hidden>
                      {budgetPct}%
                    </span>
                  </Link>
                )}
              </div>
              <p className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-callout text-ink-2">
                {d.prevSpent > 0 || d.spent > 0 ? (
                  <span className={`inline-flex items-center gap-1 font-medium ${delta > 0 ? "text-warn" : "text-good"}`}>
                    {delta > 0 ? <ArrowUpRight size={16} aria-hidden /> : <ArrowDownRight size={16} aria-hidden />}
                    {money(Math.abs(delta), { whole: true })} {delta > 0 ? "more" : "less"}
                  </span>
                ) : null}
                <span>
                  than {formatMonth(d.prev).split(" ")[0]}
                  {d.isCurrent ? " by this date" : ""}
                </span>
              </p>
              <p className="mt-0.5 text-callout text-ink-3">
                {plural(d.receiptCount, "receipt")}
                {budget && <> · {d.spent > budget ? `${money(d.spent - budget, { whole: true })} over budget` : `${money(budget - d.spent, { whole: true })} left of ${money(budget, { whole: true })}`}</>}
              </p>
            </MonthHero>

            <section className="card p-4 max-lg:order-2">
              <h2 className="mb-2 text-headline">Coming up</h2>
              {soon.items.length === 0 && soon.charges.length === 0 ? (
                <p className="py-2 text-callout text-ink-3">No return deadlines or expected charges in the next couple of weeks.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {soon.items.map((x) => {
                    const days = x.date && relativeDays(d.today, x.date);
                    return (
                      <li key={x.key}>
                        <Link href={x.href} className="flex items-center gap-3 py-2.5">
                          <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${x.kind === "warranty" ? "bg-accent-soft text-accent" : "bg-warn-soft text-warn"}`}>
                            {x.kind === "warranty" ? <ShieldCheck size={16} /> : <RotateCcw size={16} />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-callout">{x.title}</span>
                            <span className="block text-footnote text-ink-2">{x.detail}</span>
                          </span>
                          {x.date && (
                            <span className="shrink-0 text-right text-callout">
                              <span className="block font-medium">{days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days} days`}</span>
                              <span className="block text-footnote text-ink-3">{formatDate(x.date)}</span>
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                  {soon.charges.map((c) => (
                    <li key={c.id} className="flex items-center gap-3 py-2.5">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-ink-2">
                        <Repeat size={16} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-callout">{c.name}</span>
                        <span className="block text-footnote text-ink-2">Expected {c.subscription ? "subscription" : "charge"}</span>
                      </span>
                      <span className="shrink-0 text-right text-callout">
                        <span className="tnum block font-medium">~{money(c.cents)}</span>
                        <span className="block text-footnote text-ink-3">{formatDate(c.date)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {subs.count > 0 && (
                <Link href="/budgets#recurring" className="mt-2 flex min-h-11 items-center justify-between rounded-xl bg-surface-2 px-3 text-callout">
                  <span className="text-ink-2">{plural(subs.count, "subscription")}</span>
                  <span className="tnum font-medium">{money(subs.cents)}/mo</span>
                </Link>
              )}
            </section>

            <div className="max-lg:order-3">
              <MonthColumns title="Last 6 months" data={d.trend} highlight={month} />
            </div>

            <section className="card p-4 max-lg:order-4">
              <div className="mb-3 flex items-baseline justify-between">
                <h2 className="font-semibold">Where it went</h2>
                <Link href={month === thisMonth ? "/budgets" : `/budgets?month=${month}`} className="hit text-callout font-medium text-accent">
                  {d.categories.length > TOP ? `All ${d.categories.length}` : "Budgets"}
                </Link>
              </div>
              <MeterList
                scale="spent"
                emptyText="Nothing spent this month yet."
                rows={d.categories.slice(0, TOP).map((c) => ({
                  key: c.id ?? "none",
                  name: c.name,
                  icon: c.icon,
                  color: c.color,
                  cents: c.cents,
                  budgetCents: ownerId ? null : c.budgetCents,
                  href: `/receipts?category=${c.id ?? "none"}&from=${month}-01&to=${monthEnd(month)}${ownerId ? `&person=${ownerId}` : ""}`,
                }))}
              />
            </section>
          </div>

          <div className="contents lg:block lg:space-y-4">
            {!ownerId && people.length > 1 && d.byPerson.size > 0 && (
              <section className="card p-4 max-lg:order-5">
                <h2 className="mb-3 font-semibold">Who spent it</h2>
                <ul className="space-y-3">
                  {people
                    .map((p) => ({ ...p, cents: d.byPerson.get(p.id) ?? 0 }))
                    .sort((a, b) => b.cents - a.cents)
                    .map((p, _, arr) => (
                      <li key={p.id}>
                        <Link href={href({ person: p.id })} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-1 hover:bg-surface-2">
                          <Avatar name={p.name} color={p.color} />
                          <div className="min-w-0 flex-1">
                            <div className="flex justify-between gap-2 text-callout">
                              <span className="truncate">{p.id === user.id ? `${p.name} (me)` : p.name}</span>
                              <span className="tnum font-medium">{money(p.cents, { whole: true })}</span>
                            </div>
                            <div className="mt-1.5 h-2 rounded-full">
                              <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(p.cents > 0 ? 2 : 0, (p.cents / Math.max(1, arr[0]!.cents)) * 100)}%` }} />
                            </div>
                          </div>
                        </Link>
                      </li>
                    ))}
                </ul>
              </section>
            )}

            <section className="max-lg:order-1">
              <div className="mb-2 flex items-baseline justify-between px-1">
                <h2 className="font-semibold">Added lately</h2>
                <Link href="/receipts" className="hit text-callout font-medium text-accent">
                  All receipts
                </Link>
              </div>
              <ul className="card divide-y divide-line overflow-hidden">
                {recent.rows.map((r, i) => (
                  <li key={r.id} className={i > 2 ? "max-lg:hidden" : ""}>
                    <ReceiptListItem r={r} today={d.today} showOwner={!ownerId} />
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </PageBody>
    </>
  );
}
