import { BankConnections } from "@/components/BankConnections";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { listAccounts, unclaimedNumbers } from "@/lib/bank";
import { env } from "@/lib/env";
import { formatDate, plural } from "@/lib/format";
import { type ConnectionView, listConnections } from "@/lib/plaid/connections";
import { householdPeople } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { CardControls } from "./CardControls";

export const metadata = { title: "Cards and accounts" };

function detail(b: ConnectionView): string {
  if (b.status === "setup") return "Not finished: choose its accounts";
  if (b.status === "login") return "Needs you to sign in again";
  const at = b.syncedAt && new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: env.timezone }).format(b.syncedAt);
  return [plural(b.accounts.length, "account"), at ? `last checked ${at}` : "fetching charges now", b.problem && "trouble last time"].filter(Boolean).join(" · ");
}

export default async function CardsPage() {
  const user = await requireUser("member");
  const [accounts, numbers, people, banks] = await Promise.all([listAccounts(user.id, true), unclaimedNumbers(user.id), householdPeople(), env.plaid ? listConnections(user.id) : null]);
  return (
    <>
      <PageHeader title="Cards and accounts" back={{ href: "/settings", label: "Settings" }} />
      <PageBody narrow className="space-y-6">
        {banks && <BankConnections connections={banks.map((b) => ({ id: b.id, bank: b.bank, status: b.status, detail: detail(b), accounts: b.accounts.map((a) => a.name) }))} />}
        <CardControls
          accounts={accounts.map(({ uploads, ...a }) => ({ ...a, uploads: uploads.map((u) => ({ id: u.id, added: u.added, days: `${formatDate(u.from)} to ${formatDate(u.to)}` })) }))}
          numbers={numbers}
          people={people.map((p) => ({ id: p.id, name: p.name }))}
          userId={user.id}
        />
      </PageBody>
    </>
  );
}
