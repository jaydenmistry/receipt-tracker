import { PageBody, PageHeader } from "@/components/PageHeader";
import { listAccounts, unclaimedNumbers } from "@/lib/bank";
import { formatDate } from "@/lib/format";
import { householdPeople } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { CardControls } from "./CardControls";

export const metadata = { title: "Cards and accounts" };

export default async function CardsPage() {
  const user = await requireUser("member");
  const [accounts, numbers, people] = await Promise.all([listAccounts(user.id), unclaimedNumbers(user.id), householdPeople()]);
  return (
    <>
      <PageHeader title="Cards and accounts" back={{ href: "/settings", label: "Settings" }} />
      <PageBody narrow className="space-y-6">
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
