import { formatDate, money } from "@/lib/format";
import { Layout } from "./pdf-layout";

/**
 * What someone is asked to pay back from a card statement, as a PDF for its
 * holder to pass on. It only ever gets what they're asked for: not what the
 * holder keeps, not that a charge was split, and not what it came to in all.
 */
export async function buildStatementPdf(x: { card: string; opens: string; closes: string; lines: readonly { date: string; store: string; cents: number; kept: number }[] }): Promise<Buffer> {
  const lines = x.lines.map((l) => ({ date: l.date, store: l.store, cents: l.cents - l.kept })).filter((l) => l.cents !== 0);
  const total = lines.reduce((s, l) => s + l.cents, 0);
  const when = `${formatDate(x.opens)} to ${formatDate(x.closes)}`;
  const title = `${money(total)} to pay back`;
  const l = await Layout.create(title, `${x.card}, ${when}`);
  l.title(title, `${x.card}, ${when}`);
  l.table(
    [
      { header: "Date", width: 2 },
      { header: "Where", width: 6 },
      { header: "Amount", width: 2, align: "right" },
    ],
    [...[...lines].sort((a, b) => a.date.localeCompare(b.date)).map((y) => [formatDate(y.date), y.store, money(y.cents)]), ["Total", "", money(total)]],
    { boldLast: true, size: 10.5 },
  );
  return l.finish();
}

/** "blue-visa-2026-12-02.pdf" */
export const statementFile = (card: string, closes: string): string => `${card.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "card"}-${closes}.pdf`;
