import { and, count, eq, gt, isNull } from "drizzle-orm";
import { Bell, CreditCard, Cpu, Smartphone, Tags, UserRound, Users, Wand2 } from "lucide-react";
import { headers } from "next/headers";
import { Group, NavRow } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { signInRejected } from "@/lib/ai/problem";
import { backupProblem, readBackupStatus } from "@/lib/backups";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { plural } from "@/lib/format";
import { hasRole, requireUser } from "@/lib/session";
import { getSetting } from "@/lib/settings";

export const metadata = { title: "Settings" };

async function systemHint(): Promise<{ text: string; tone: "warn" | "bad" | null }> {
  const [ai, limited, lastError, lastSuccess, seen] = await Promise.all([getSetting("aiStatus"), getSetting("aiLimitedUntil"), getSetting("aiLastError"), getSetting("aiLastSuccessAt"), getSetting("workerSeenAt")]);
  if (!seen || Date.now() - Date.parse(seen) > 5 * 60_000) return { text: "Background worker isn't running", tone: "bad" };
  if ((ai && ai.provider !== "off" && !ai.configured) || signInRejected(lastError, lastSuccess)) return { text: "Claude needs attention", tone: "bad" };
  if (limited && Date.parse(limited) > Date.now()) return { text: "Claude usage limit reached", tone: "warn" };
  if (env.backupDir && backupProblem(await readBackupStatus())) return { text: "Backups need a look", tone: "bad" };
  return { text: "Everything's running", tone: null };
}

export default async function SettingsPage() {
  const user = await requireUser();
  const admin = user.role === "admin";
  const [system, household, categories, rules, shortcut] = await Promise.all([
    admin ? systemHint() : null,
    admin
      ? Promise.all([
          db.select({ n: count() }).from(schema.user).where(eq(schema.user.disabled, false)),
          db.select({ n: count() }).from(schema.invites).where(and(isNull(schema.invites.acceptedAt), isNull(schema.invites.revokedAt), gt(schema.invites.expiresAt, new Date()))),
        ]).then(([[people], [invites]]) => ({ people: people?.n ?? 0, invites: invites?.n ?? 0 }))
      : null,
    admin ? db.select({ n: count() }).from(schema.categories).where(eq(schema.categories.archived, false)).then(([r]) => r?.n ?? 0) : null,
    hasRole(user, "member") ? db.select({ n: count() }).from(schema.categoryRules).then(([r]) => r?.n ?? 0) : null,
    // Only on Apple's devices, which are the ones that can use it, or to turn it off.
    hasRole(user, "member") && (/iPhone|iPad|Macintosh/.test((await headers()).get("user-agent") ?? "") || db.$count(schema.uploadKeys, eq(schema.uploadKeys.userId, user.id)).then((n) => n > 0)),
  ]);

  return (
    <>
      <PageHeader title="Settings" back={{ href: "/more", label: "More" }} />
      <PageBody narrow className="space-y-6">
        <Group title="You" id="g-you">
          <NavRow href="/settings/account" icon={UserRound} tile="blue" label="Your account" detail="Name, text size, password" />
          <NavRow href="/settings/notifications" icon={Bell} tile="pink" label="Notifications" detail="Push alerts on your phone" />
          {shortcut && <NavRow href="/settings/shortcut" icon={Smartphone} tile="teal" label="iPhone Shortcut" detail="Add receipts from any app’s Share button" />}
        </Group>

        {(household || rules !== null) && (
          <Group title="Household" id="g-household">
            {household && (
              <NavRow
                href="/settings/household"
                icon={Users}
                tile="green"
                label="People"
                value={household.people}
                detail={household.invites ? `${plural(household.invites, "invite")} waiting to be accepted` : "Invites and roles"}
              />
            )}
            {categories !== null && <NavRow href="/settings/categories" icon={Tags} tile="orange" label="Categories" value={categories} />}
            {rules !== null && <NavRow href="/settings/cards" icon={CreditCard} tile="indigo" label="Cards and accounts" detail="Whose card is whose" />}
            {rules !== null && <NavRow href="/settings/rules" icon={Wand2} tile="purple" label="Filing rules" value={rules || undefined} detail={rules ? "Learned from your edits" : "Learned as you correct receipts"} />}
          </Group>
        )}

        {system && (
          <Group title="System" id="g-system">
            <NavRow href="/settings/system" icon={Cpu} tile="gray" label="System" detail={system.text} tone={system.tone} />
          </Group>
        )}
      </PageBody>
    </>
  );
}
