import { and, asc, desc, gt, isNull } from "drizzle-orm";
import { Avatar } from "@/components/Badges";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { Aliases, InviteForm, PersonControls, RevokeInvite } from "./HouseholdControls";

export const metadata = { title: "Household" };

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
      <PageHeader title="Household" subtitle="Who can sign in, and what they can do." back={{ href: "/settings", label: "Settings" }} />
      <PageBody>
        <div className="max-w-2xl space-y-4">
          <section className="card px-4 pt-3 pb-1">
            <h2 className="font-semibold">People</h2>
            <ul className="divide-y divide-line">
              {people.map((p) => (
                <li key={p.id} className={`flex flex-wrap gap-x-3 gap-y-2 py-3 ${p.disabled ? "opacity-60" : ""}`}>
                  <Avatar name={p.name} color={p.color} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium">
                      {p.name}
                      {p.id === me.id && <span className="font-normal text-ink-3"> (you)</span>}
                      {p.disabled && <span className="ml-2 chip bg-surface-2 text-ink-2">Disabled</span>}
                    </p>
                    <p className="truncate text-xs text-ink-2">
                      {p.email} · joined {day(p.createdAt)}
                    </p>
                    {env.imapAddress && !p.disabled && <Aliases userId={p.id} aliases={aliasesBy.get(p.id) ?? []} />}
                  </div>
                  <div className="w-full pl-12 sm:w-auto sm:pl-0">
                    <PersonControls id={p.id} role={p.role} disabled={p.disabled} isMe={p.id === me.id} />
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="card p-4">
            <h2 className="mb-1 font-semibold">Invite someone</h2>
            <p className="mb-3 text-sm text-ink-2">Only people with an invite link can create an account.</p>
            <InviteForm />
          </section>

          {invites.length > 0 && (
            <section className="card px-4 pt-3 pb-1">
              <h2 className="font-semibold">Waiting to join</h2>
              <ul className="divide-y divide-line">
                {invites.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{i.email}</p>
                      <p className="text-xs text-ink-3">
                        <span className="capitalize">{i.role}</span> · link expires {day(i.expiresAt)}
                      </p>
                    </div>
                    <RevokeInvite id={i.id} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </PageBody>
    </>
  );
}
