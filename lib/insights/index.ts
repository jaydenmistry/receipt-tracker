import "server-only";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { AiError, getAiClient } from "@/lib/ai";
import { noteAiError } from "@/lib/ai/status";
import { db, schema } from "@/lib/db";
import { formatMonth, money } from "@/lib/format";
import { enqueue } from "@/lib/jobs";
import { priceJumps } from "@/lib/products/prices";
import { getSetting } from "@/lib/settings";
import { loadAllocations, loadCategoryTree, monthEnd, shiftMonth } from "@/lib/spending";
import { oftenBought } from "@/lib/stores";
import { computeMonthStats, type MonthStats } from "./stats";

export type { MonthStats } from "./stats";

export interface Report {
  headline: string;
  sections: { title: string; body: string }[];
}

/** Household-shared receipts only: a report everyone reads never draws on private ones. */
export async function loadMonthStats(month: string): Promise<MonthStats> {
  const household = { household: true } as const;
  const prev = shiftMonth(month, -1);
  const [current, history, tree, budgets, series, often] = await Promise.all([
    loadAllocations(household, `${month}-01`, monthEnd(month)),
    loadAllocations(household, `${shiftMonth(month, -6)}-01`, monthEnd(prev)),
    loadCategoryTree(),
    db.select({ categoryId: schema.budgets.categoryId, amountCents: schema.budgets.amountCents }).from(schema.budgets),
    db.select().from(schema.recurringSeries).where(eq(schema.recurringSeries.dismissed, false)),
    oftenBought(household),
  ]);
  return computeMonthStats({
    month,
    current,
    previous: history.filter((a) => a.date.startsWith(prev)),
    history,
    categories: tree.cats,
    budgets,
    series: series.map((s) => ({ merchantId: s.merchantId, merchantName: s.merchantName, cadence: s.cadence, isSubscription: s.isSubscription })),
    priceJumps: priceJumps(often, month),
  });
}

function pct(now: number, before: number): string {
  if (before === 0) return "";
  const p = Math.round(((now - before) / before) * 100);
  return p === 0 ? "about the same as" : `${Math.abs(p)}% ${p > 0 ? "more than" : "less than"}`;
}

/** The facts, in words Claude (or the fallback) can work from. */
export function describeStats(s: MonthStats): string {
  const prevName = formatMonth(shiftMonth(s.month, -1));
  const lines = [
    `Month: ${formatMonth(s.month)}`,
    `Total spent: ${money(s.totalCents)} over ${s.receiptCount} receipts. ${prevName}: ${money(s.prevTotalCents)} over ${s.prevReceiptCount} receipts.`,
  ];
  if (s.overallBudgetCents) lines.push(`Overall monthly budget: ${money(s.overallBudgetCents)} (${Math.round((s.totalCents / s.overallBudgetCents) * 100)}% used).`);
  lines.push("", "By category (this month / last month / budget):");
  for (const c of s.categories) lines.push(`- ${c.name}: ${money(c.cents)} / ${money(c.prevCents)} / ${c.budgetCents ? `${money(c.budgetCents)} (${Math.round((c.cents / c.budgetCents) * 100)}% used)` : "no budget"}`);
  lines.push("", "Purchases well above usual:");
  if (s.unusual.length === 0) lines.push("- none");
  for (const u of s.unusual)
    lines.push(`- ${u.merchant} on ${u.date}: ${money(u.cents)}; usual ${u.basis === "merchant" ? "receipt at this store" : `${u.categoryName ?? "category"} receipt`} is about ${money(u.typicalCents)}`);
  lines.push("", "Bills and subscriptions:");
  if (s.billChanges.length === 0) lines.push("- no changes");
  for (const b of s.billChanges)
    lines.push(
      b.kind === "changed"
        ? `- ${b.merchant}${b.subscription ? " (subscription)" : ""}: ${money(b.fromCents)} last time, ${money(b.toCents)} this month`
        : `- ${b.merchant}${b.subscription ? " (subscription)" : ""}: usually ${money(b.fromCents)} a month, no charge this month`,
    );
  if (s.priceJumps?.length) {
    lines.push("", "Regular items that cost more (each compared with its usual price at the same store):");
    for (const p of s.priceJumps) lines.push(`- ${p.name} at ${p.merchant}: ${money(p.fromCents)} before, ${money(p.toCents)} now`);
  }
  return lines.join("\n");
}

/** Used when Claude isn't available: the same facts, plainly. */
export function plainReport(s: MonthStats): Report {
  const month = formatMonth(s.month);
  const prevName = formatMonth(shiftMonth(s.month, -1));
  const change = pct(s.totalCents, s.prevTotalCents);
  const sections: Report["sections"] = [];

  const vs: string[] = [];
  vs.push(s.prevTotalCents ? `${money(s.totalCents)} in total, ${change} ${prevName} (${money(s.prevTotalCents)}).` : `${money(s.totalCents)} in total.`);
  const moved = s.categories
    .map((c) => ({ c, d: c.cents - c.prevCents }))
    .filter((x) => x.c.prevCents > 0 && Math.abs(x.d) >= 2000)
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
  if (moved) vs.push(`The biggest change was ${moved.c.name}: ${money(moved.c.cents)}, ${moved.d > 0 ? "up" : "down"} ${money(Math.abs(moved.d))}.`);
  const over = s.categories.filter((c) => c.budgetCents && c.cents > c.budgetCents);
  if (over.length) vs.push(`Over budget: ${over.map((c) => `${c.name} (${money(c.cents)} of ${money(c.budgetCents)})`).join(", ")}.`);
  else if (s.categories.some((c) => c.budgetCents)) vs.push("Every category stayed within its budget.");
  sections.push({ title: `Compared with ${prevName}`, body: vs.join(" ") });

  if (s.unusual.length)
    sections.push({
      title: "Bigger than usual",
      body: s.unusual.map((u) => `- ${u.merchant}, ${money(u.cents)} (usually about ${money(u.typicalCents)})`).join("\n"),
    });
  if (s.billChanges.length)
    sections.push({
      title: "Bills and subscriptions",
      body: s.billChanges.map((b) => (b.kind === "changed" ? `- ${b.merchant} went from ${money(b.fromCents)} to ${money(b.toCents)}` : `- No ${b.merchant} charge this month (usually ${money(b.fromCents)})`)).join("\n"),
    });
  if (s.priceJumps?.length)
    sections.push({ title: "Prices that went up", body: s.priceJumps.map((p) => `- ${p.name} at ${p.merchant}: ${money(p.toCents)}, was ${money(p.fromCents)}`).join("\n") });

  return { headline: `${month}: ${money(s.totalCents)} across ${s.receiptCount === 1 ? "1 receipt" : `${s.receiptCount} receipts`}`, sections };
}

const ReportSchema = z.object({
  headline: z.string().min(1).max(120),
  sections: z.array(z.object({ title: z.string().min(1).max(60), body: z.string().min(1).max(900) })).min(1).max(4),
});

const SYSTEM = `You write a family's monthly spending report from facts they give you. It is read on a phone by everyone in the household.
- Use only the numbers given. Never estimate, extrapolate or invent figures, stores or reasons.
- Cover, in this order and only where there is something to say: how spending compared with last month and with budgets; purchases that were well above usual; bills or subscriptions that changed price or didn't come; regular items that cost more.
- The app shows the full category breakdown right under your report, so don't list every category: mention only the two or three changes that matter most. Don't restate receipt counts unless they explain something.
- Do not give advice, savings tips, judgments or encouragement. State what happened.
- Calm, plain, specific. Short sentences. US dollars as $1,234.56. Plain text only: no markdown except "- " at the start of a line for a list.
- headline: one sentence, under 90 characters, the single most useful fact.
- 1 to 3 sections, each with a short title (2-4 words) and a body under 60 words.`;

const JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["headline", "sections"],
  properties: {
    headline: { type: "string" },
    sections: {
      type: "array",
      minItems: 1,
      maxItems: 3,
      items: { type: "object", additionalProperties: false, required: ["title", "body"], properties: { title: { type: "string" }, body: { type: "string" } } },
    },
  },
};

export function reportToMarkdown(r: Report): string {
  return [`# ${r.headline}`, ...r.sections.map((s) => `## ${s.title}\n${s.body.trim()}`)].join("\n\n");
}

export function markdownToReport(md: string): Report {
  const [head, ...rest] = md.split(/\n(?=## )/);
  return {
    headline: (head ?? "").replace(/^# /, "").trim(),
    sections: rest.map((block) => {
      const [title, ...body] = block.replace(/^## /, "").split("\n");
      return { title: (title ?? "").trim(), body: body.join("\n").trim() };
    }),
  };
}

export type InsightsOutcome = { kind: "done" } | { kind: "retry"; error: string } | { kind: "defer"; until: Date; reason: string };

/**
 * Worker job: write (or rewrite) a month's report. Months with no shared
 * receipts get no report. `notify` is set by the monthly schedule only.
 */
export async function runInsights(month: string, opts: { notify?: boolean; attempts: number; maxAttempts: number }): Promise<InsightsOutcome> {
  const stats = await loadMonthStats(month);
  if (stats.receiptCount === 0) return { kind: "done" };

  let report: Report | null = null;
  let model: string | null = null;
  const limitedUntil = await getSetting("aiLimitedUntil");
  if (limitedUntil && new Date(limitedUntil) > new Date() && opts.attempts < opts.maxAttempts) {
    return { kind: "defer", until: new Date(limitedUntil), reason: "Claude usage limit" };
  }
  try {
    const client = await getAiClient();
    if (client) {
      const res = await client.run({ system: SYSTEM, images: [], text: describeStats(stats), jsonSchema: JSON_SCHEMA, maxOutputTokens: 1500 });
      const parsed = ReportSchema.safeParse(res.output);
      if (parsed.success) {
        report = parsed.data;
        model = res.model;
      }
    }
  } catch (err) {
    const last = opts.attempts >= opts.maxAttempts;
    if (err instanceof AiError && err.kind === "UsageLimited" && !last) return { kind: "defer", until: err.resetsAt ?? new Date(Date.now() + 3_600_000), reason: err.message };
    if (err instanceof AiError && (err.kind === "Unavailable" || err.kind === "Timeout") && !last) return { kind: "retry", error: err.message };
    await noteAiError(err);
    console.error(JSON.stringify({ msg: "insights: writing without Claude", month, error: err instanceof Error ? err.message : String(err) }));
  }
  report ??= plainReport(stats);

  await db
    .insert(schema.insights)
    .values({ month, markdown: reportToMarkdown(report), stats, model })
    .onConflictDoUpdate({ target: schema.insights.month, set: { markdown: reportToMarkdown(report), stats, model, createdAt: new Date() } });
  if (opts.notify) await enqueue("notify", { kind: "monthly_report", month }, { dedupeKey: `report:${month}` });
  return { kind: "done" };
}

export async function reportMonths(): Promise<string[]> {
  const rows = await db.select({ month: schema.insights.month }).from(schema.insights).orderBy(asc(schema.insights.month));
  return rows.map((r) => r.month).reverse();
}
