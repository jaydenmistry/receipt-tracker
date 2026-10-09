import { and, desc, eq, gt } from "drizzle-orm";
import { headers } from "next/headers";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { getAuth } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { deviceName } from "@/lib/device";
import { env } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { PERSON_COLORS } from "@/lib/people";
import { requireUser } from "@/lib/session";
import { AppearancePicker, GoogleLink, Passkeys, PasswordForm, ProfileForm, Sessions } from "./AccountForms";

export const metadata = { title: "Your account" };

const day = (d: Date | null) => (d ? formatDate(d.toISOString().slice(0, 10)) : "a while ago");

export default async function AccountPage() {
  const user = await requireUser();
  const [current, passkeys, accounts, sessions] = await Promise.all([
    getAuth().api.getSession({ headers: await headers() }),
    db.select().from(schema.passkey).where(eq(schema.passkey.userId, user.id)).orderBy(desc(schema.passkey.createdAt)),
    db.select({ id: schema.account.id, providerId: schema.account.providerId }).from(schema.account).where(eq(schema.account.userId, user.id)),
    db
      .select()
      .from(schema.session)
      .where(and(eq(schema.session.userId, user.id), gt(schema.session.expiresAt, new Date())))
      .orderBy(desc(schema.session.updatedAt))
      .limit(20),
  ]);
  const providers = new Set(accounts.map((a) => a.providerId));
  const hasPassword = providers.has("credential");
  const googleAccount = accounts.find((a) => a.providerId === "google")?.id ?? null;

  return (
    <>
      <PageHeader title="Your account" subtitle={user.email} back={{ href: "/settings", label: "Settings" }} />
      <PageBody>
        <div className="max-w-2xl space-y-4">
          <section className="card p-4">
            <h2 className="mb-3 font-semibold">Profile</h2>
            <ProfileForm name={user.name} color={user.color} colors={PERSON_COLORS} />
          </section>

          <section className="card p-4">
            <h2 className="mb-1 font-semibold">Appearance</h2>
            <p className="mb-3 text-sm text-ink-2">System matches your phone or computer. Saved for you on every device.</p>
            <AppearancePicker value={user.appearance} />
          </section>

          <section className="card p-4">
            <h2 className="mb-1 font-semibold">Face ID &amp; passkeys</h2>
            <p className="mb-3 text-sm text-ink-2">Sign in with your face or fingerprint instead of typing a password. Add one on each phone or computer you use.</p>
            <Passkeys passkeys={passkeys.map((p) => ({ id: p.id, name: p.name ?? "Passkey", added: day(p.createdAt), synced: p.backedUp }))} />
          </section>

          {env.google && (
            <section className="card p-4">
              <h2 className="mb-3 font-semibold">Google</h2>
              <GoogleLink accountId={googleAccount} canUnlink={hasPassword || passkeys.length > 0} />
            </section>
          )}

          <section className="card p-4">
            <h2 className="mb-3 font-semibold">Password</h2>
            <PasswordForm hasPassword={hasPassword} />
          </section>

          <section className="card p-4">
            <h2 className="mb-1 font-semibold">Signed in on</h2>
            <Sessions
              sessions={sessions.map((s) => ({
                id: s.id,
                device: deviceName(s.userAgent),
                detail: `Last active ${day(s.updatedAt)}`,
                current: s.id === current?.session.id,
              }))}
            />
          </section>
        </div>
      </PageBody>
    </>
  );
}
