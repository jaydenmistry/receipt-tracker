import { FileText } from "lucide-react";
import Link from "next/link";
import { DrawnCheck } from "@/components/DrawnCheck";
import { Group, NavRow } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { formatDate, money, plural } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { type CardStatements, loadStatements, type MoneyIn, moneyFor, type Statement, theirCards, toPayBack } from "@/lib/statements";
import { ClosingDay } from "./ClosingDay";

export const metadata = { title: "Card statements" };

/** The latest ones. Older ones that were paid back are a tap away. */
const RECENT = 12;

export default async function StatementsPage() {
  const user = await requireUser("member");
  const [cards, tracked] = await Promise.all([theirCards(user.id), loadStatements(user.id)]);
  const offers = new Map(await Promise.all(tracked.map(async (c) => [c.id, await moneyFor(user.id, c.statements)] as const)));
  const waiting = tracked.flatMap((c) => c.statements.filter((s) => !s.open && !s.paid && toPayBack(s) > 0));

  return (
    <>
      <PageHeader title="Card statements" back={{ href: "/payback", label: "Paying back" }} />
      <PageBody narrow className="space-y-6">
        {tracked.length === 0 ? (
          <div className="card flex flex-col items-center gap-4 px-6 py-10 text-center">
            <div className="flex size-16 items-center justify-center rounded-3xl bg-accent-soft text-accent">
              <FileText size={30} aria-hidden />
            </div>
            <div>
              <h2 className="text-title">Does someone pay back your card?</h2>
              <p className="mt-1 text-callout text-ink-2">Leave out what’s yours on each statement, and get a PDF of the rest to pass on.</p>
            </div>
            {cards.length === 0 && (
              <Link href="/bank" data-nav="forward" className="btn-primary h-12">
                Add your card first
              </Link>
            )}
          </div>
        ) : waiting.length > 0 ? (
          <section className="card p-4" aria-label="Not paid back yet">
            <p className="text-callout text-ink-2">Not paid back yet</p>
            <p className="tnum mt-1 text-[min(2.75rem,13vw)] leading-none font-semibold tracking-[-0.03em]">{money(waiting.reduce((n, s) => n + toPayBack(s), 0))}</p>
            <p className="mt-2 text-callout text-ink-2">{plural(waiting.length, "statement")}</p>
          </section>
        ) : (
          <div className="card flex flex-col items-center gap-2 px-4 py-8">
            <DrawnCheck ring className="size-12 text-good" />
            <p className="text-headline">Everything is paid back</p>
          </div>
        )}

        {tracked.map((c) => (
          <Months key={c.id} card={c} offers={offers.get(c.id)!} title={tracked.length > 1 ? c.name : "Statements"} />
        ))}
        {cards.map((c) => (
          <ClosingDay key={c.id} accountId={c.id} name={c.name} value={c.closingDay} />
        ))}
        <p className="px-4 text-footnote text-ink-2">Only you see this. Nobody is told anything, and the PDF never says what you left out.</p>
      </PageBody>
    </>
  );
}

function Months({ card, offers, title }: { card: CardStatements; offers: Map<string, MoneyIn>; title: string }) {
  const old = card.statements.filter((s, i) => i > RECENT && s.paid);
  const row = (s: Statement) => {
    const offer = offers.get(s.closes);
    return (
      <NavRow
        key={s.closes}
        href={`/payback/statements/${card.id}/${s.closes}`}
        label={s.open ? "Open now" : formatDate(s.closes)}
        detail={s.open ? `Closes ${formatDate(s.closes, "day")}` : s.paid ? `Paid back on ${formatDate(s.paid.date)}` : offer ? `Paid back? ${money(offer.cents)} came in on ${formatDate(offer.date, "day")}` : toPayBack(s) > 0 ? "Not paid back yet" : "Nothing to pay back"}
        value={<span className="tnum">{money(s.paid ? s.paid.cents : toPayBack(s))}</span>}
      />
    );
  };
  return (
    <>
      <Group title={title} id={`g-${card.id}`}>
        {card.statements.filter((s) => !old.includes(s)).map(row)}
      </Group>
      {old.length > 0 && (
        <details className="group">
          <summary className="hit inline-flex min-h-11 cursor-pointer list-none items-center px-4 text-callout text-accent [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">Show {old.length} older</span>
            <span className="hidden group-open:inline">Hide older ones</span>
          </summary>
          <Group>{old.map(row)}</Group>
        </details>
      )}
    </>
  );
}
