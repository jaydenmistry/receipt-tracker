import { ArrowDownRight, ArrowUpRight, Camera, ChevronLeft, ChevronRight, ClipboardCheck, Repeat, RotateCcw, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Badges";
import { MeterList } from "@/components/charts/MeterList";
import { MonthColumns } from "@/components/charts/MonthColumns";
import { PageBody } from "@/components/PageHeader";
import { ReceiptListItem } from "@/components/ReceiptListItem";
import { dashboardData, hasAnyReceipts, subscriptionsMonthly, upcoming } from "@/lib/dashboard";
import { formatDate, formatMonth, money, plural, relativeDays } from "@/lib/format";
import { todayIso } from "@/lib/receipts/extract";
import { householdPeople, listReceipts, reviewCount } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { monthEnd, shiftMonth } from "@/lib/spending/allocate";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function HomePage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const people = await householdPeople();
  const personParam = one(sp.person);
  const ownerId = people.some((p) => p.id === personParam) ? personParam : null;
  const monthParam = one(sp.month);

  const thisMonth = todayIso().slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) && monthParam <= thisMonth ? monthParam : thisMonth;

  const [d, soon, subs, recent, toReview, any] = await Promise.all([
    dashboardData(user.id, month, ownerId),
    upcoming(user.id),
    subscriptionsMonthly(),
    listReceipts(user.id, ownerId ? { person: ownerId } : {}, 1, 5),
    user.role === "viewer" ? Promise.resolve(0) : reviewCount(user.id),
    hasAnyReceipts(user.id),
  ]);

  const href = (patch: { month?: string; person?: string | null }) => {
    const q = new URLSearchParams();
    const m = patch.month ?? month;
    const p = patch.person === undefined ? ownerId : patch.person;
    if (m !== d.today.slice(0, 7)) q.set("month", m);
    if (p) q.set("person", p);
    return q.size ? `/?${q}` : "/";
  };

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
          <h1 className="text-2xl font-semibold">Welcome, {firstName}</h1>
          <p className="text-ink-2">Snap your first receipt. Claude reads it, files it, and this page fills up with where the money goes.</p>
          {user.role !== "viewer" && (
            <Link href="/scan" className="btn-primary">
              <Camera size={18} /> Add a receipt
            </Link>
          )}
        </div>
      </PageBody>
    );
  }

  return (
    <PageBody className="space-y-4 pt-4 lg:pt-8">
      {/* Filters: one row, above everything they scope. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav className="flex items-center gap-1" aria-label="Month">
          <Link href={href({ month: shiftMonth(month, -1) })} className="btn-ghost min-h-10 px-2" aria-label="Previous month">
            <ChevronLeft size={20} />
          </Link>
          <span className="min-w-36 text-center font-semibold">{formatMonth(month)}</span>
          {month < d.today.slice(0, 7) ? (
            <Link href={href({ month: nextMonth })} className="btn-ghost min-h-10 px-2" aria-label="Next month">
              <ChevronRight size={20} />
            </Link>
          ) : (
            <span className="w-10" />
          )}
        </nav>
        {people.length > 1 && (
          <div className="flex gap-1 overflow-x-auto rounded-xl bg-surface-2 p-1" role="group" aria-label="Whose spending">
            <Link href={href({ person: null })} aria-current={!ownerId} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${!ownerId ? "bg-surface shadow-sm" : "text-ink-2"}`}>
              Everyone
            </Link>
            {people.map((p) => (
              <Link
                key={p.id}
                href={href({ person: p.id })}
                aria-current={ownerId === p.id}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium whitespace-nowrap ${ownerId === p.id ? "bg-surface shadow-sm" : "text-ink-2"}`}
              >
                <Avatar name={p.name} color={p.color} size={20} />
                {p.id === user.id ? "Me" : p.name.split(" ")[0]}
              </Link>
            ))}
          </div>
        )}
      </div>

      {toReview > 0 && (
        <Link href="/review" className="flex items-center gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn hover:brightness-[0.98]">
          <ClipboardCheck size={18} />
          <span className="flex-1">{plural(toReview, "receipt")} waiting for a quick check</span>
          <ChevronRight size={18} />
        </Link>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-4">
          <section className="card p-5">
            <p className="text-sm text-ink-2">{d.isCurrent ? `Spent so far in ${formatMonth(month).split(" ")[0]}` : `Spent in ${formatMonth(month)}`}</p>
            <p className="mt-1 text-5xl font-semibold tracking-tight">{money(d.spent, { whole: d.spent >= 100_000 })}</p>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
              {d.prevSpent > 0 || d.spent > 0 ? (
                <span className={`inline-flex items-center gap-1 font-medium ${delta > 0 ? "text-warn" : "text-good"}`}>
                  {delta > 0 ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}
                  {money(Math.abs(delta), { whole: true })} {delta > 0 ? "more" : "less"}
                </span>
              ) : null}
              <span>
                than {formatMonth(d.prev).split(" ")[0]}
                {d.isCurrent ? " by this date" : ""}
              </span>
            </p>
            <p className="mt-0.5 text-sm text-ink-3">{plural(d.receiptCount, "receipt")}</p>
            {d.overallBudget && !ownerId && (
              <div className="mt-4">
                <MeterList
                  rows={[{ key: "overall", name: "Monthly budget", icon: "receipt-text", color: "var(--color-accent)", cents: d.spent, budgetCents: d.overallBudget, href: "/budgets" }]}
                  emptyText=""
                />
              </div>
            )}
          </section>

          <MonthColumns title="Last 6 months" data={d.trend} highlight={month} />

          <section className="card p-4">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="font-semibold">Where it went</h2>
              <Link href="/budgets" className="text-sm font-medium text-accent">
                Budgets
              </Link>
            </div>
            <MeterList
              emptyText="Nothing spent this month yet."
              rows={d.categories.slice(0, 10).map((c) => ({
                key: c.id ?? "none",
                name: c.name,
                icon: c.icon,
                color: c.color,
                cents: c.cents,
                budgetCents: ownerId ? null : c.budgetCents,
                href: c.id ? `/receipts?category=${c.id}&from=${month}-01&to=${monthEnd(month)}${ownerId ? `&person=${ownerId}` : ""}` : undefined,
              }))}
            />
          </section>
        </div>

        <div className="space-y-4">
          {!ownerId && people.length > 1 && d.byPerson.size > 0 && (
            <section className="card p-4">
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
                          <div className="flex justify-between gap-2 text-[15px]">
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

          <section className="card p-4">
            <h2 className="mb-2 font-semibold">Coming up</h2>
            {soon.items.length === 0 && soon.charges.length === 0 ? (
              <p className="py-2 text-sm text-ink-3">No return deadlines or expected charges in the next couple of weeks.</p>
            ) : (
              <ul className="divide-y divide-line">
                {soon.items.map((x) => {
                  const days = relativeDays(d.today, x.date);
                  return (
                    <li key={x.key}>
                      <Link href={`/receipts/${x.receiptId}`} className="flex items-center gap-3 py-2.5">
                        <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${x.kind === "return" ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent"}`}>
                          {x.kind === "return" ? <RotateCcw size={16} /> : <ShieldCheck size={16} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px]">{x.title}</span>
                          <span className="block text-xs text-ink-2">{x.detail}</span>
                        </span>
                        <span className="shrink-0 text-right text-sm">
                          <span className="block font-medium">{days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days} days`}</span>
                          <span className="block text-xs text-ink-3">{formatDate(x.date)}</span>
                        </span>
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
                      <span className="block truncate text-[15px]">{c.name}</span>
                      <span className="block text-xs text-ink-2">Expected {c.subscription ? "subscription" : "charge"}</span>
                    </span>
                    <span className="shrink-0 text-right text-sm">
                      <span className="tnum block font-medium">~{money(c.cents)}</span>
                      <span className="block text-xs text-ink-3">{formatDate(c.date)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {subs.count > 0 && (
              <Link href="/budgets#recurring" className="mt-2 flex items-center justify-between rounded-xl bg-surface-2 px-3 py-2 text-sm">
                <span className="text-ink-2">{plural(subs.count, "subscription")}</span>
                <span className="tnum font-medium">{money(subs.cents)}/mo</span>
              </Link>
            )}
          </section>

          <section>
            <div className="mb-2 flex items-baseline justify-between px-1">
              <h2 className="font-semibold">Recent</h2>
              <Link href="/receipts" className="text-sm font-medium text-accent">
                All receipts
              </Link>
            </div>
            <ul className="card divide-y divide-line overflow-hidden">
              {recent.rows.map((r) => (
                <li key={r.id}>
                  <ReceiptListItem r={r} showOwner={!ownerId} />
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </PageBody>
  );
}
