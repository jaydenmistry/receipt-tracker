import { BarChart3, Camera, ChevronRight, ClipboardCheck, CreditCard, Download, Landmark, PiggyBank, RotateCcw, Settings, ShieldCheck, Store, Trash2 } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Badges";
import { Group, NavRow } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { reviewCount } from "@/lib/receipts/queries";
import { openReturns } from "@/lib/send-backs";
import { requireUser } from "@/lib/session";

export const metadata = { title: "More" };

export default async function MorePage() {
  const user = await requireUser();
  const [n, returns] = user.role === "viewer" ? [0, []] : await Promise.all([reviewCount(user.id), openReturns(user.id)]);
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

        <Group title="Every day" id="g-everyday">
          {user.role !== "viewer" && <NavRow href="/scan" icon={Camera} tile="indigo" label="Added today" detail="Add photos or a PDF here too" />}
          {user.role !== "viewer" && <NavRow href="/review" icon={ClipboardCheck} tile="orange" label="To check" badge={n} />}
          <NavRow href="/budgets" icon={PiggyBank} tile="blue" label="Budgets" />
          <NavRow href="/returns" icon={RotateCcw} tile="teal" label="Returns" badge={returns.filter((x) => x.asks).length} />
          <NavRow href="/warranties" icon={ShieldCheck} tile="green" label="Warranties" />
        </Group>

        <Group title="Records" id="g-records">
          <NavRow href="/insights" icon={BarChart3} tile="indigo" label="Insights" />
          <NavRow href="/stores" icon={Store} tile="pink" label="Stores" />
          <NavRow href="/bank" icon={CreditCard} tile="purple" label="Bank charges" />
          <NavRow href="/taxes" icon={Landmark} tile="green" label="Taxes" />
          <NavRow href="/exports" icon={Download} tile="blue" label="Exports" />
          {user.role !== "viewer" && <NavRow href="/receipts/deleted" icon={Trash2} tile="gray" label="Recently deleted" />}
        </Group>

        <Group>
          <NavRow href="/settings" icon={Settings} tile="gray" label="Settings" />
        </Group>
      </PageBody>
    </>
  );
}
