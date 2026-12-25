import { notFound } from "next/navigation";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { env } from "@/lib/env";
import { statementFile } from "@/lib/exports/statement";
import { formatDate } from "@/lib/format";
import { addDays } from "@/lib/receipts/derive";
import { todayIso } from "@/lib/receipts/extract";
import { requireUser } from "@/lib/session";
import { findStatement, moneyFor } from "@/lib/statements";
import { StatementView } from "./StatementView";

export const metadata = { title: "Statement" };

export default async function StatementPage({ params }: { params: Promise<{ account: string; closes: string }> }) {
  const user = await requireUser("member");
  const { account, closes } = await params;
  const found = await findStatement(user.id, account, closes);
  if (!found) notFound();
  const { card, statement } = found;
  const today = todayIso(env.timezone);
  return (
    <>
      <PageHeader title={statement.open ? "Open now" : formatDate(closes)} subtitle={`${card.name}, ${formatDate(statement.opens, "day")} to ${formatDate(closes, "day")}`} back={{ href: "/payback/statements", label: "Statements" }} />
      <PageBody narrow className="space-y-6">
        <StatementView accountId={card.id} statement={statement} file={statementFile(card.name, closes)} offer={(await moneyFor(user.id, [statement])).get(closes) ?? null} late={!statement.open && today <= addDays(closes, 2)} today={today} />
      </PageBody>
    </>
  );
}
