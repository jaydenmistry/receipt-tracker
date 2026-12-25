import { ChevronRight, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DrawnCheck } from "@/components/DrawnCheck";
import { Group } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { env } from "@/lib/env";
import { formatDate, money } from "@/lib/format";
import { todayIso } from "@/lib/receipts/extract";
import { requireUser } from "@/lib/session";
import { type BalanceLine, findBalance } from "@/lib/split";
import { forText, lineTitle, METHODS, owesText, statementText } from "@/lib/split/statement";
import { RemovePayment, SettleUp, ShareBalance } from "./BalanceControls";

export const metadata = { title: "Paying back" };

export default async function BalancePage({ params }: { params: Promise<{ pair: string }> }) {
  const user = await requireUser();
  const { pair } = await params;
  const found = await findBalance(user.id, pair);
  if (!found) notFound();
  const { balance: b, mine } = found;
  const today = todayIso(env.timezone);
  const editable = mine && user.role !== "viewer";
  const sign = b.net < 0 ? -1 : 1;
  const signed = (c: number) => (c < 0 ? `−${money(-c)}` : money(c));

  const line = (l: BalanceLine) => {
    const body = (
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3">
        <span className="min-w-0 flex-[1_1_9rem]">
          <span className="block truncate text-body">{lineTitle(l, b, mine)}</span>
          <span className="block text-footnote text-ink-2">
            {formatDate(l.date)}
            {l.coveredFor.length > 0 && ` · ${forText(l, mine)}`}
            {l.kind === "payment" && l.method && l.method !== "other" && ` · ${METHODS[l.method as keyof typeof METHODS]}`}
            {l.kind === "receipt" && !l.hidden && l.total !== Math.abs(l.cents) && ` · of ${money(l.total)}`}
          </span>
          {l.off && !l.hidden && (
            <span className="flex items-center gap-1 text-footnote text-warn">
              <TriangleAlert size={13} aria-hidden /> Check the split
            </span>
          )}
        </span>
        <span className={`tnum shrink-0 text-body ${l.cents * sign < 0 ? "text-good" : "text-ink-2"}`}>{signed(l.cents * sign)}</span>
      </span>
    );
    const row = "flex min-h-14 items-center gap-2 px-4 py-2";
    return l.kind === "receipt" && l.ref ? (
      <Link key={l.id} href={`/receipts/${l.ref}`} data-nav="forward" className={`${row} hover:bg-surface-2 active:bg-surface-2`}>
        {body}
        <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
      </Link>
    ) : (
      <div key={l.id} className={row}>
        {body}
        {l.kind === "payment" && l.ref && l.removable && editable && <RemovePayment id={l.ref} />}
      </div>
    );
  };

  return (
    <>
      <PageHeader title={mine ? b.other.short : `${b.me.short} and ${b.other.short}`} back={{ href: "/payback", label: "Paying back" }} />
      <PageBody narrow className="space-y-6">
        <section className="card space-y-4 p-4">
          <div>
            {b.net === 0 ? (
              <p className="flex items-center gap-3 text-title">
                <DrawnCheck ring className="size-10 text-good" /> {owesText(b, mine)}
              </p>
            ) : (
              <>
                <p className="text-callout text-ink-2">{owesText(b, mine)}</p>
                <p className="tnum mt-1 text-[min(2.75rem,13vw)] leading-none font-semibold tracking-[-0.03em]">{money(Math.abs(b.net))}</p>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {editable && <SettleUp party={b.other.party} name={b.other.short} net={b.net} today={today} />}
            {b.open.length > 0 && <ShareBalance text={statementText(b, today)} pdf={`/api/payback/${pair}`} />}
          </div>
        </section>
        {b.open.length > 0 && (
          <Group title="Not paid back yet" id="g-open">
            {b.open.map(line)}
          </Group>
        )}
        {b.settled.length > 0 && (
          <details className="group">
            <summary className="hit inline-flex min-h-11 cursor-pointer list-none items-center px-4 text-callout text-accent [&::-webkit-details-marker]:hidden">
              <span className="group-open:hidden">Show what’s settled</span>
              <span className="hidden group-open:inline">Hide what’s settled</span>
            </summary>
            <Group title="Settled" id="g-settled">
              {b.settled.map(line)}
            </Group>
          </details>
        )}
      </PageBody>
    </>
  );
}
