import { and, count, eq, gt, isNull } from "drizzle-orm";
import { Bell, ChevronRight, Cpu, type LucideIcon, Tags, UserRound, Users, Wand2 } from "lucide-react";
import Link from "next/link";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { backupProblem, readBackupStatus } from "@/lib/backups";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { plural } from "@/lib/format";
import { hasRole, requireUser, type Role } from "@/lib/session";
import { getSetting } from "@/lib/settings";

export const metadata = { title: "Settings" };

interface Entry {
  href: string;
  label: string;
  icon: LucideIcon;
  min: Role;
  hint?: Promise<string | null>;
  tone?: Promise<"warn" | "bad" | null>;
}

async function systemHint(): Promise<{ text: string; tone: "warn" | "bad" | null }> {
  const [limited, lastError, seen] = await Promise.all([getSetting("aiLimitedUntil"), getSetting("aiLastError"), getSetting("workerSeenAt")]);
  if (!seen || Date.now() - Date.parse(seen) > 5 * 60_000) return { text: "Background worker isn't running", tone: "bad" };
  if (lastError && Date.now() - Date.parse(lastError.at) < 24 * 3_600_000) return { text: "Claude needs attention", tone: "bad" };
  if (limited && Date.parse(limited) > Date.now()) return { text: "Claude usage limit reached", tone: "warn" };
  if (env.backupDir && backupProblem(await readBackupStatus())) return { text: "Backups need a look", tone: "bad" };
  return { text: "Everything's running", tone: null };
}

export default async function SettingsPage() {
  const user = await requireUser();
  const system = user.role === "admin" ? systemHint() : null;
  const entries: Entry[] = [
    { href: "/settings/notifications", label: "Notifications", icon: Bell, min: "viewer", hint: Promise.resolve("Push alerts on your phone") },
    { href: "/settings/account", label: "Your account", icon: UserRound, min: "viewer", hint: Promise.resolve("Name, appearance, password, Face ID") },
    {
      href: "/settings/household",
      label: "Household",
      icon: Users,
      min: "admin",
      hint: (async () => {
        const [[people], [invites]] = await Promise.all([
          db.select({ n: count() }).from(schema.user).where(eq(schema.user.disabled, false)),
          db.select({ n: count() }).from(schema.invites).where(and(isNull(schema.invites.acceptedAt), isNull(schema.invites.revokedAt), gt(schema.invites.expiresAt, new Date()))),
        ]);
        return [plural(people?.n ?? 0, "person", "people"), invites?.n ? `${plural(invites.n, "invite")} pending` : null].filter(Boolean).join(" · ");
      })(),
    },
    {
      href: "/settings/categories",
      label: "Categories",
      icon: Tags,
      min: "admin",
      hint: db
        .select({ n: count() })
        .from(schema.categories)
        .where(eq(schema.categories.archived, false))
        .then(([r]) => plural(r?.n ?? 0, "category", "categories")),
    },
    {
      href: "/settings/rules",
      label: "Filing rules",
      icon: Wand2,
      min: "member",
      hint: db
        .select({ n: count() })
        .from(schema.categoryRules)
        .then(([r]) => (r?.n ? `${plural(r.n, "rule")} learned from your edits` : "Learned as you correct receipts")),
    },
    { href: "/settings/system", label: "System", icon: Cpu, min: "admin", hint: system?.then((s) => s.text), tone: system?.then((s) => s.tone) },
  ];
  const visible = entries.filter((e) => hasRole(user, e.min));
  const hints = await Promise.all(visible.map((e) => e.hint ?? null));
  const tones = await Promise.all(visible.map((e) => e.tone ?? null));

  return (
    <>
      <PageHeader title="Settings" />
      <PageBody>
        <ul className="card max-w-2xl divide-y divide-line overflow-hidden">
          {visible.map(({ href, label, icon: Icon }, i) => (
            <li key={href}>
              <Link href={href} className="flex items-center gap-3 px-4 py-3.5 hover:bg-surface-2">
                <Icon size={20} className="shrink-0 text-ink-2" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px]">{label}</span>
                  {hints[i] && <span className={`block truncate text-xs ${tones[i] === "bad" ? "text-bad" : tones[i] === "warn" ? "text-warn" : "text-ink-2"}`}>{hints[i]}</span>}
                </span>
                <ChevronRight size={18} className="shrink-0 text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      </PageBody>
    </>
  );
}
