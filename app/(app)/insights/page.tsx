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
import { shiftMonth } from "@/lib/spending/allocate";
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
    <div className="space-y-2 text-[15px] leading-relaxed text-ink-2">
      {blocks.map((b, i) =>
        b.list ? (
          <ul key={i} className="list-disc space-y-0.5 pl-5 marker:text-ink-3">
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
  if (Math.abs(d) < 100) return <span className="text-xs text-ink-3">same as last month</span>;
  const Icon = d > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-0.5 text-xs text-ink-3">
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
        <PageHeader title="Insights" subtitle="A short report on the 1st of each month." />
        <PageBody>
          <div className="card max-w-2xl space-y-3 p-6">
            <p className="text-[15px] text-ink-2">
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
      <PageHeader title="Insights" subtitle="A short report on the 1st of each month." />
      <PageBody>
        <div className="max-w-2xl space-y-3">
          {months.length > 1 && (
            <nav aria-label="Reports" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {months.map((m) => (
                <Link
                  key={m}
                  href={`/insights?month=${m}`}
                  aria-current={m === month ? "page" : undefined}
                  className="shrink-0 rounded-full border border-line px-3 py-1.5 text-sm text-ink-2 aria-[current=page]:border-accent aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent"
                >
                  {formatMonth(m)}
                </Link>
              ))}
            </nav>
          )}

          <article className="card space-y-4 p-5">
            <div>
              <p className="text-xs font-medium tracking-wide text-ink-3 uppercase">{formatMonth(stats.month)}</p>
              <h2 className="mt-1 text-xl leading-snug font-semibold">{report.headline}</h2>
            </div>
            {report.sections.map((s) => (
              <section key={s.title}>
                <h3 className="mb-1 text-[15px] font-semibold">{s.title}</h3>
                <Body text={s.body} />
              </section>
            ))}
          </article>

          <section className="card p-4" aria-labelledby="by-category">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 id="by-category" className="text-[17px] font-semibold">
                By category
              </h2>
              <p className="text-sm text-ink-2">
                <span className="font-semibold text-ink tabular-nums">{money(stats.totalCents)}</span>
                {stats.prevTotalCents > 0 && (
                  <span className="text-ink-3">
                    {" "}
                    · {prevName} {money(stats.prevTotalCents)}
                  </span>
                )}
              </p>
            </div>
            <ul className="space-y-3">
              {stats.categories.map((c) => {
                const over = c.budgetCents !== null && c.cents > c.budgetCents;
                return (
                  <li key={c.id ?? "none"} className="flex items-center gap-3">
                    <CategoryIcon icon={c.icon} color={c.color} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-medium">{c.name}</span>
                        <span className="shrink-0 text-sm tabular-nums">{money(c.cents)}</span>
                      </div>
                      <div className="relative mt-1 h-1.5 rounded-full bg-surface-2" aria-hidden>
                        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(c.cents / maxCents) * 100}%`, background: categoryInk(c.color) }} />
                        {c.budgetCents !== null && <div className="absolute -inset-y-0.5 w-0.5 rounded-full bg-ink-2" style={{ left: `${Math.min(100, (c.budgetCents / maxCents) * 100)}%` }} />}
                      </div>
                      <div className="mt-0.5 flex justify-between gap-2">
                        <Change now={c.cents} before={c.prevCents} />
                        {c.budgetCents !== null && (
                          <span className={`text-xs ${over ? "font-medium text-bad" : "text-ink-3"}`}>
                            {over ? `${money(c.cents - c.budgetCents)} over` : `${Math.round((c.cents / c.budgetCents) * 100)}%`} of {money(c.budgetCents, { whole: true })}
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            {stats.categories.some((c) => c.budgetCents !== null) && <p className="mt-3 text-xs text-ink-3">The tick on a bar marks its budget.</p>}
          </section>

          {stats.unusual.length > 0 && (
            <section className="card p-4" aria-labelledby="unusual">
              <h2 id="unusual" className="mb-2 text-[17px] font-semibold">
                Bigger than usual
              </h2>
              <ul className="divide-y divide-line">
                {stats.unusual.map((u) => (
                  <li key={u.receiptId}>
                    <Link href={`/receipts/${u.receiptId}`} className="flex items-center justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block truncate text-[15px]">{u.merchant}</span>
                        <span className="block truncate text-xs text-ink-3">
                          {formatDate(u.date)} · usually about {money(u.typicalCents)}
                          {u.basis === "category" && u.categoryName ? ` for ${u.categoryName}` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 text-[15px] font-medium tabular-nums">{money(u.cents)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {stats.billChanges.length > 0 && (
            <section className="card p-4" aria-labelledby="bills">
              <h2 id="bills" className="mb-2 text-[17px] font-semibold">
                Bills &amp; subscriptions
              </h2>
              <ul className="divide-y divide-line">
                {stats.billChanges.map((b) => (
                  <li key={b.merchant} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block truncate text-[15px]">{b.merchant}</span>
                      <span className="block truncate text-xs text-ink-3">{b.kind === "changed" ? `was ${money(b.fromCents)}` : `no charge this month · usually ${money(b.fromCents)}`}</span>
                    </span>
                    {b.kind === "changed" && <span className="shrink-0 text-[15px] font-medium tabular-nums">{money(b.toCents)}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <footer className="space-y-1 px-1 text-xs text-ink-3">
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
      </PageBody>
    </>
  );
}
