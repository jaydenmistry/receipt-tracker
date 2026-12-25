import { ChevronRight, HandCoins } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Badges";
import { DrawnCheck } from "@/components/DrawnCheck";
import { Group, NavRow } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { formatDate, money, plural } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { type Balance, loadBalances, partySlug, repaymentGuesses } from "@/lib/split";
import { owesText } from "@/lib/split/statement";
import { loadStatements, theirCards, toPayBack } from "@/lib/statements";
import { RepaymentQuestion } from "./RepaymentQuestion";

export const metadata = { title: "Paying back" };

export default async function PaybackPage() {
  const user = await requireUser();
  const editable = user.role !== "viewer";
  const { mine, others } = await loadBalances(user.id);
  const guesses = editable ? await repaymentGuesses(user.id, mine) : [];
  const open = mine.filter((b) => b.net !== 0);
  const even = mine.filter((b) => b.net === 0);
  const between = others.filter((b) => b.net !== 0);
  // Only ever about their own cards.
  const [cards, statements] = editable ? await Promise.all([theirCards(user.id), loadStatements(user.id)]) : [[], []];
  const unpaid = statements.flatMap((c) => c.statements.filter((s) => !s.open && !s.paid && toPayBack(s) > 0));

  return (
    <>
      <PageHeader title="Paying back" />
      <PageBody narrow className="space-y-6">
        {guesses.map((g) => (
          <RepaymentQuestion key={g.chargeId} chargeId={g.chargeId} date={g.date} when={formatDate(g.date)} cents={g.cents} description={g.description} party={g.from.party} name={g.from.short} net={g.net} />
        ))}
        {mine.length === 0 && between.length === 0 ? (
          <div className="card flex flex-col items-center gap-4 px-6 py-12 text-center">
            <div className="flex size-16 items-center justify-center rounded-3xl bg-accent-soft text-accent">
              <HandCoins size={30} aria-hidden />
            </div>
            <div>
              <h2 className="text-title">Nobody owes anything</h2>
              <p className="mt-1 text-callout text-ink-2">When you buy something for someone else, open its receipt and tap For. What they owe you adds up here.</p>
            </div>
          </div>
        ) : (
          <>
            {open.length > 0 ? (
              <Group title="You" id="g-you">
                {open.map((b) => (
                  <BalanceRow key={b.other.party} b={b} mine />
                ))}
              </Group>
            ) : (
              <div className="card flex flex-col items-center gap-2 px-4 py-8">
                <DrawnCheck ring className="size-12 text-good" />
                <p className="text-headline">You’re even with everyone</p>
              </div>
            )}
            {between.length > 0 && (
              <Group title="In the household" id="g-household">
                {between.map((b) => (
                  <BalanceRow key={`${b.me.party}~${b.other.party}`} b={b} />
                ))}
              </Group>
            )}
            {even.length > 0 && (
              <Group title="Even" id="g-even">
                {even.map((b) => (
                  <BalanceRow key={b.other.party} b={b} mine />
                ))}
              </Group>
            )}
          </>
        )}
        <Group>
          {cards.length > 0 && (
            <NavRow
              href="/payback/statements"
              label="Card statements"
              detail={statements.length === 0 ? "When someone pays back your whole card" : unpaid.length ? `${plural(unpaid.length, "statement")} not paid back yet` : "Everything is paid back"}
              value={unpaid.length > 0 && <span className="tnum">{money(unpaid.reduce((n, s) => n + toPayBack(s), 0))}</span>}
            />
          )}
          <NavRow href="/payback/people" label="People" detail="Friends, who pays together, and who covers you" />
        </Group>
      </PageBody>
    </>
  );
}

function BalanceRow({ b, mine = false }: { b: Balance; mine?: boolean }) {
  const receipts = b.open.filter((l) => l.kind === "receipt").length;
  return (
    <Link href={mine ? `/payback/${partySlug(b.other.party)}` : `/payback/${partySlug(b.me.party)}~${partySlug(b.other.party)}`} data-nav="forward" className="flex min-h-16 items-center gap-3 px-4 py-2.5 hover:bg-surface-2 active:bg-surface-2">
      <span className="flex shrink-0 -space-x-2">
        {b.other.members.slice(0, 2).map((p) => (
          <span key={p.who} className="flex rounded-full ring-2 ring-surface">
            <Avatar name={p.name} color={p.color} size={36} />
          </span>
        ))}
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
        <span className="min-w-0 flex-[1_1_7rem]">
          <span className="block text-body">{owesText(b, mine)}</span>
          {receipts > 0 && <span className="block text-footnote text-ink-2">{plural(receipts, "receipt")}</span>}
        </span>
        {b.net !== 0 && <span className="tnum text-body font-semibold">{money(Math.abs(b.net))}</span>}
      </span>
      <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
    </Link>
  );
}
