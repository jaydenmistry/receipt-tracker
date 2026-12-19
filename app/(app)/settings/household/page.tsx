import { and, asc, desc, gt, isNull } from "drizzle-orm";
import { Group } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { SetUpPhone } from "./SetUpPhone";
import { InviteForm, PersonRow, RevokeInvite } from "./HouseholdControls";

export const metadata = { title: "People" };

const day = (d: Date) => formatDate(d.toISOString().slice(0, 10));

export default async function HouseholdPage() {
  const me = await requireUser("admin");
  const [people, aliases, invites] = await Promise.all([
    db.select().from(schema.user).orderBy(asc(schema.user.disabled), asc(schema.user.createdAt)),
    db.select().from(schema.userAliases),
    db
      .select()
      .from(schema.invites)
      .where(and(isNull(schema.invites.acceptedAt), isNull(schema.invites.revokedAt), gt(schema.invites.expiresAt, new Date())))
      .orderBy(desc(schema.invites.createdAt)),
  ]);
  const aliasesBy = new Map<string, string[]>();
  for (const a of aliases) aliasesBy.set(a.userId, [...(aliasesBy.get(a.userId) ?? []), a.email]);

  return (
    <>
      <PageHeader title="People" subtitle="Who can sign in, and what they can do." back={{ href: "/settings", label: "Settings" }} />
      <PageBody narrow className="space-y-6">
        <Group>
          <SetUpPhone people={people.filter((p) => !p.disabled && p.role !== "admin").map((p) => ({ id: p.id, name: p.name, color: p.color }))} />
        </Group>

        <Group title="People" id="g-people" note="Tap someone to change their role or the addresses they forward receipts from.">
          {people.map((p) => (
            <PersonRow
              key={p.id}
              person={{
                id: p.id,
                name: p.name,
                email: p.email,
                color: p.color,
                role: p.role,
                disabled: p.disabled,
                isMe: p.id === me.id,
                joined: day(p.createdAt),
                aliases: env.imapAddress && !p.disabled ? (aliasesBy.get(p.id) ?? []) : null,
              }}
            />
          ))}
        </Group>

        <Group title="Invite with a link" id="g-invite" note="For someone who’d rather sign up by themselves, with a password or Google.">
          <div className="p-4">
            <InviteForm />
          </div>
        </Group>

        {invites.length > 0 && (
          <Group title="Waiting to join" id="g-waiting">
            {invites.map((i) => (
              <div key={i.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body">{i.email}</p>
                  <p className="text-footnote text-ink-2">
                    <span className="capitalize">{i.role}</span> · link expires {day(i.expiresAt)}
                  </p>
                </div>
                <RevokeInvite id={i.id} />
              </div>
            ))}
          </Group>
        )}
      </PageBody>
    </>
  );
}
