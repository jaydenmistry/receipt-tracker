import { eq } from "drizzle-orm";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { CategoryIcon } from "@/components/CategoryIcon";
import { categoryInk } from "@/lib/category-style";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { formatDate, formatMonth, money } from "@/lib/format";
import { markdownToReport, reportMonths, type MonthStats } from "@/lib/insights";
import { todayIso } from "@/lib/receipts/extract";
import { requireUser } from "@/lib/session";
import { monthEnd, shiftMonth } from "@/lib/spending/allocate";
import { env } from "@/lib/env";
import { WriteReport } from "./WriteReport";

export const metadata = { title: "Insights" };

/** Report text: paragraphs, and "- " lines as lists. */
function Body({ text }: { text: string }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const list = line.startsWith("- ");
    const last = blocks.at(-1);
    if (last && last.list === list && list) last.lines.push(line.slice(2));
    else blocks.push({ list, lines: [list ? line.slice(2) : line] });
  }
  return (
    <div className="space-y-3 text-body leading-7 text-ink">
      {blocks.map((b, i) =>
        b.list ? (
          <ul key={i} className="list-disc space-y-1 pl-5 marker:text-ink-3">
            {b.lines.map((l, j) => (
              <li key={j}>{l}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{b.lines.join(" ")}</p>
        ),
      )}
    </div>
  );
}

function Change({ now, before }: { now: number; before: number }) {
  const d = now - before;
  if (before === 0 && now === 0) return null;
  if (Math.abs(d) < 100) return <span className="text-footnote text-ink-3">same as last month</span>;
  const Icon = d > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-0.5 text-footnote text-ink-3">
      <Icon size={13} aria-hidden />
      {money(Math.abs(d))} {d > 0 ? "more" : "less"}
    </span>
  );
}

export default async function InsightsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requireUser();
  const months = await reportMonths();
  const asked = (await searchParams).month;
  const month = asked && months.includes(asked) ? asked : months[0];
  const row = month ? await db.query.insights.findFirst({ where: eq(schema.insights.month, month) }) : undefined;
  const lastMonth = shiftMonth(todayIso(env.timezone).slice(0, 7), -1);
  const isAdmin = user.role === "admin";

  if (!row) {
    return (
      <>
        <PageHeader title="Insights" subtitle="A short report on the 1st of each month." back={{ href: "/more", label: "More" }} />
        <PageBody>
          <div className="card max-w-2xl space-y-3 p-6">
            <p className="text-callout text-ink-2">
              The first report arrives on the 1st. Claude looks at the month&apos;s shared receipts and notes how spending compared with the month before and your budgets, anything bigger than
              usual, and bills or subscriptions that changed.
            </p>
            {isAdmin && <WriteReport month={lastMonth} label={`Write ${formatMonth(lastMonth)}'s report now`} since={null} />}
          </div>
        </PageBody>
      </>
    );
  }

  const report = markdownToReport(row.markdown);
  const saved = row.stats as MonthStats;
  // Reports keep each category's look from when they were written; show today's
  // colour and icon so a recoloured category matches the rest of the app.
  const look = new Map(
    (await db.select({ id: schema.categories.id, icon: schema.categories.icon, color: schema.categories.color }).from(schema.categories)).map((c) => [c.id, c]),
  );
  const stats: MonthStats = {
    ...saved,
    categories: saved.categories.map((c) => {
      const now = c.id ? look.get(c.id) : undefined;
      return now ? { ...c, icon: now.icon, color: now.color } : c;
    }),
  };
  const prevName = formatMonth(shiftMonth(stats.month, -1)).split(" ")[0];
  const maxCents = Math.max(1, ...stats.categories.map((c) => Math.max(c.cents, c.budgetCents ?? 0)));

  return (
    <>
      <PageHeader title="Insights" subtitle="A short report on the 1st of each month." back={{ href: "/more", label: "More" }} />
      <PageBody>
        <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start lg:gap-6 lg:space-y-0">
          <div className="min-w-0 space-y-4">
            {months.length > 1 && (
              <nav aria-label="Reports" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
                {months.map((m) => (
                  <Link
                    key={m}
                    href={`/insights?month=${m}`}
                    aria-current={m === month ? "page" : undefined}
                    className="pressable flex min-h-11 shrink-0 items-center rounded-full border border-line px-3.5 text-callout text-ink-2 aria-[current=page]:border-accent aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent"
                  >
                    {formatMonth(m)}
                  </Link>
                ))}
              </nav>
            )}

            {/* A reading surface: a 60-70 character measure, body-size type in full ink. */}
            <article className="card p-5 sm:px-8 sm:py-7">
              <div className="max-w-[65ch] space-y-6">
                <header>
                  <p className="text-footnote font-semibold text-ink-2">{formatMonth(stats.month)}</p>
                  <h2 className="mt-1 text-title text-balance">{report.headline}</h2>
                </header>
                {report.sections.map((s) => (
                  <section key={s.title}>
                    <h3 className="mb-1.5 text-headline">{s.title}</h3>
                    <Body text={s.body} />
                  </section>
                ))}
              </div>
            </article>
            <footer className="space-y-1 px-1 text-footnote text-ink-3">
              <p>
                {row.model ? "Written by Claude" : "Written without Claude (it wasn't available)"} from {stats.receiptCount === 1 ? "1 shared receipt" : `${stats.receiptCount} shared receipts`}. Private
                receipts aren&apos;t included.
              </p>
              {isAdmin && (
                <div className="flex flex-wrap gap-x-4">
                  <WriteReport month={stats.month} label="Rewrite this report" since={row.createdAt.toISOString()} />
                  {!months.includes(lastMonth) && <WriteReport month={lastMonth} label={`Write ${formatMonth(lastMonth)}'s now`} since={null} />}
                </div>
              )}
            </footer>
          </div>

          <div className="min-w-0 space-y-4">
            <section className="card p-4" aria-labelledby="by-category">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <h2 id="by-category" className="text-headline whitespace-nowrap">
                  By category
                </h2>
                <p className="text-callout text-ink-2">
                  <span className="font-semibold text-ink tabular-nums">{money(stats.totalCents)}</span>
                  {stats.prevTotalCents > 0 && (
                    <span className="text-ink-3">
                      {" "}
                      · {prevName} {money(stats.prevTotalCents)}
                    </span>
                  )}
                </p>
              </div>
              <ul className="-mx-2 space-y-0.5">
                {stats.categories.map((c) => {
                  const over = c.budgetCents !== null && c.cents > c.budgetCents;
                  const row = (
                    <>
                      <CategoryIcon icon={c.icon} color={c.color} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-callout font-medium">{c.name}</span>
                          <span className="shrink-0 text-callout tabular-nums">{money(c.cents)}</span>
                        </div>
                        <div className="relative mt-1 h-1.5 rounded-full bg-surface-2" aria-hidden>
                          <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(c.cents / maxCents) * 100}%`, background: categoryInk(c.color) }} />
                          {c.budgetCents !== null && <div className="absolute -inset-y-0.5 w-0.5 rounded-full bg-ink-2" style={{ left: `${Math.min(100, (c.budgetCents / maxCents) * 100)}%` }} />}
                        </div>
                        <div className="mt-0.5 flex justify-between gap-2">
                          <Change now={c.cents} before={c.prevCents} />
                          {c.budgetCents !== null && (
                            <span className={`text-footnote ${over ? "font-medium text-bad" : "text-ink-3"}`}>
                              {over ? `${money(c.cents - c.budgetCents)} over` : `${Math.round((c.cents / c.budgetCents) * 100)}%`} of {money(c.budgetCents, { whole: true })}
                            </span>
                          )}
                        </div>
                      </div>
                    </>
                  );
                  // Tap a category to see its receipts for the month.
                  return (
                    <li key={c.id ?? "none"}>
                      {c.id ? (
                        <Link
                          href={`/receipts?category=${c.id}&from=${stats.month}-01&to=${monthEnd(stats.month)}`}
                          data-nav="forward"
                          aria-label={`${c.name}: ${money(c.cents)}. See its receipts`}
                          className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-surface-2"
                        >
                          {row}
                        </Link>
                      ) : (
                        <div className="flex items-center gap-3 px-2 py-1.5">{row}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {stats.categories.some((c) => c.budgetCents !== null) && <p className="mt-3 text-footnote text-ink-3">The tick on a bar marks its budget.</p>}
            </section>

            {stats.unusual.length > 0 && (
              <section className="card p-4" aria-labelledby="unusual">
                <h2 id="unusual" className="mb-2 text-headline">
                  Bigger than usual
                </h2>
                <ul className="divide-y divide-line">
                  {stats.unusual.map((u) => (
                    <li key={u.receiptId}>
                      <Link href={`/receipts/${u.receiptId}`} className="flex items-center justify-between gap-3 py-2.5">
                        <span className="min-w-0">
                          <span className="block truncate text-callout">{u.merchant}</span>
                          <span className="block truncate text-footnote text-ink-3">
                            {formatDate(u.date)} · usually about {money(u.typicalCents)}
                            {u.basis === "category" && u.categoryName ? ` for ${u.categoryName}` : ""}
                          </span>
                        </span>
                        <span className="shrink-0 text-callout font-medium tabular-nums">{money(u.cents)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {stats.priceJumps && stats.priceJumps.length > 0 && (
              <section className="card p-4" aria-labelledby="prices">
                <h2 id="prices" className="mb-2 text-headline">
                  Prices that went up
                </h2>
                <ul className="divide-y divide-line">
                  {stats.priceJumps.map((p) => (
                    <li key={`${p.productId}-${p.merchant}`}>
                      <Link href={`/items/${p.productId}`} data-nav="forward" className="flex items-center justify-between gap-3 py-2.5">
                        <span className="min-w-0">
                          <span className="block truncate text-callout">{p.name}</span>
                          <span className="block truncate text-footnote text-ink-3">
                            {p.merchant} · was {money(p.fromCents)}
                          </span>
                        </span>
                        <span className="shrink-0 text-callout font-medium tabular-nums">{money(p.toCents)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {stats.billChanges.length > 0 && (
              <section className="card p-4" aria-labelledby="bills">
                <h2 id="bills" className="mb-2 text-headline">
                  Bills &amp; subscriptions
                </h2>
                <ul className="divide-y divide-line">
                  {stats.billChanges.map((b) => (
                    <li key={b.merchant} className="flex items-center justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block truncate text-callout">{b.merchant}</span>
                        <span className="block truncate text-footnote text-ink-3">{b.kind === "changed" ? `was ${money(b.fromCents)}` : `no charge this month · usually ${money(b.fromCents)}`}</span>
                      </span>
                      {b.kind === "changed" && <span className="shrink-0 text-callout font-medium tabular-nums">{money(b.toCents)}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      </PageBody>
    </>
  );
}
