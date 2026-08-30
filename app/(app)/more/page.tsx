import { BarChart3, ChevronRight, ClipboardCheck, Download, Landmark, type LucideIcon, Settings, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Badges";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { reviewCount } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { SignOutButton } from "./SignOutButton";

export const metadata = { title: "More" };

export default async function MorePage() {
  const user = await requireUser();
  const n = user.role === "viewer" ? 0 : await reviewCount(user.id);
  const links: { href: string; label: string; icon: LucideIcon; badge?: number; hide?: boolean }[] = [
    { href: "/review", label: "Review", icon: ClipboardCheck, badge: n, hide: user.role === "viewer" },
    { href: "/insights", label: "Insights", icon: BarChart3 },
    { href: "/warranties", label: "Warranties & returns", icon: ShieldCheck },
    { href: "/taxes", label: "Taxes", icon: Landmark },
    { href: "/exports", label: "Exports", icon: Download },
    { href: "/settings", label: "Settings", icon: Settings },
  ];
  return (
    <>
      <PageHeader title="More" />
      <PageBody className="space-y-4">
        <div className="card flex items-center gap-3 p-4">
          <Avatar name={user.name} color={user.color} size={44} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{user.name}</p>
            <p className="truncate text-sm text-ink-2">
              {user.email} · {user.role[0]!.toUpperCase() + user.role.slice(1)}
            </p>
          </div>
        </div>
        <ul className="card divide-y divide-line overflow-hidden">
          {links
            .filter((l) => !l.hide)
            .map(({ href, label, icon: Icon, badge }) => (
              <li key={href}>
                <Link href={href} className="flex items-center gap-3 px-4 py-3.5 hover:bg-surface-2">
                  <Icon size={20} className="text-ink-2" />
                  <span className="flex-1 text-[15px]">{label}</span>
                  {badge ? <span className="chip bg-warn-soft text-warn">{badge}</span> : null}
                  <ChevronRight size={18} className="text-ink-3" />
                </Link>
              </li>
            ))}
        </ul>
        <SignOutButton />
      </PageBody>
    </>
  );
}
