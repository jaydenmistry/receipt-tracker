import { BarChart3, ChevronRight, ClipboardCheck, CreditCard, Download, HandCoins, Landmark, Settings, ShieldCheck, Store } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Badges";
import { Group, NavRow } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { reviewCount } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { SignOutButton } from "./SignOutButton";

export const metadata = { title: "More" };

export default async function MorePage() {
  const user = await requireUser();
  const n = user.role === "viewer" ? 0 : await reviewCount(user.id);
  const role = user.role[0]!.toUpperCase() + user.role.slice(1);
  return (
    <>
      <PageHeader title="More" />
      <PageBody narrow className="space-y-6">
        <Link href="/settings/account" data-nav="forward" className="card flex items-center gap-3 p-4 hover:bg-surface-2">
          <Avatar name={user.name} color={user.color} size={52} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-headline">{user.name}</span>
            <span className="block truncate text-footnote text-ink-2">
              {role} · {user.email}
            </span>
          </span>
          <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
        </Link>

        <Group>
          {user.role !== "viewer" && <NavRow href="/review" icon={ClipboardCheck} tile="orange" label="Review" badge={n} />}
          <NavRow href="/insights" icon={BarChart3} tile="indigo" label="Insights" />
          <NavRow href="/stores" icon={Store} tile="pink" label="Stores" />
          <NavRow href="/bank" icon={CreditCard} tile="purple" label="Bank charges" />
          <NavRow href="/payback" icon={HandCoins} tile="orange" label="Paying back" />
          <NavRow href="/warranties" icon={ShieldCheck} tile="teal" label="Warranties & returns" />
          <NavRow href="/taxes" icon={Landmark} tile="green" label="Taxes" />
          <NavRow href="/exports" icon={Download} tile="blue" label="Exports" />
        </Group>

        <Group>
          <NavRow href="/settings" icon={Settings} tile="gray" label="Settings" />
        </Group>

        <Group>
          <SignOutButton />
        </Group>
      </PageBody>
    </>
  );
}
