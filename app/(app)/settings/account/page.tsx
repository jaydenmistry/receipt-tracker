import { and, asc, desc, eq, gt, ne } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { Group } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { getAuth } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { deviceName } from "@/lib/device";
import { env } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { googleError } from "@/lib/google-errors";
import { PERSON_COLORS } from "@/lib/people";
import { requireUser } from "@/lib/session";
import { showTourAgain } from "../../tour-actions";
import { AppearancePicker, GoogleLink, Passkeys, PasswordForm, ProfileForm, Sessions } from "./AccountForms";
import { chosenSize, CHOSEN } from "@/lib/text-size";
import { SignOut } from "./SignOut";
import { TextSizePicker } from "./TextSizePicker";

export const metadata = { title: "Your account" };

const day = (d: Date | null) => (d ? formatDate(d.toISOString().slice(0, 10)) : "a while ago");

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const user = await requireUser();
  const [current, passkeys, accounts, sessions, [admin]] = await Promise.all([
    getAuth().api.getSession({ headers: await headers() }),
    db.select().from(schema.passkey).where(eq(schema.passkey.userId, user.id)).orderBy(desc(schema.passkey.createdAt)),
    db.select({ id: schema.account.id, providerId: schema.account.providerId }).from(schema.account).where(eq(schema.account.userId, user.id)),
    db
      .select()
      .from(schema.session)
      .where(and(eq(schema.session.userId, user.id), gt(schema.session.expiresAt, new Date())))
      .orderBy(desc(schema.session.updatedAt))
      .limit(20),
    db
      .select({ name: schema.user.name })
      .from(schema.user)
      .where(and(eq(schema.user.role, "admin"), eq(schema.user.disabled, false), ne(schema.user.id, user.id)))
      .orderBy(asc(schema.user.createdAt))
      .limit(1),
  ]);
  const providers = new Set(accounts.map((a) => a.providerId));
  const hasPassword = providers.has("credential");
  const googleAccount = accounts.find((a) => a.providerId === "google")?.id ?? null;

  return (
    <>
      <PageHeader title="Your account" subtitle={user.email} back={{ href: "/settings", label: "Settings" }} />
      <PageBody narrow className="space-y-6">
        <Group title="Profile" id="g-profile">
          <div className="p-4">
            <ProfileForm name={user.name} color={user.color} colors={PERSON_COLORS} />
          </div>
        </Group>

        <Group title="Appearance" id="g-appearance" note="System matches your phone or computer. Saved for you on every device.">
          <div className="p-4">
            <AppearancePicker value={user.appearance} />
          </div>
        </Group>

        <Group title="Text size" id="g-text" note="For this phone or computer only. It adds to the size set on the phone itself.">
          <div className="p-4">
            <TextSizePicker value={chosenSize((await cookies()).get(CHOSEN)?.value)} />
          </div>
        </Group>

        <Group title="Face ID & passkeys" id="g-passkeys" note="Sign in with your face or fingerprint instead of typing a password. Add one on each phone or computer you use.">
          <div className="p-4">
            <Passkeys passkeys={passkeys.map((p) => ({ id: p.id, name: p.name ?? "Passkey", added: day(p.createdAt), synced: p.backedUp }))} />
          </div>
        </Group>

        {env.google && (
          <Group title="Google" id="g-google">
            <div className="p-4">
              <GoogleLink accountId={googleAccount} canUnlink={hasPassword || passkeys.length > 0} error={googleError(error)} />
            </div>
          </Group>
        )}

        <Group title="Password" id="g-password">
          <div className="p-4">
            <PasswordForm hasPassword={hasPassword} />
          </div>
        </Group>

        <Group>
          <form action={showTourAgain}>
            <button type="submit" className="flex min-h-12 w-full items-center px-4 text-left text-body text-accent hover:bg-surface-2">
              Show the tour again
            </button>
          </form>
        </Group>

        <Group title="Signed in on" id="g-sessions">
          <div className="px-4 py-2">
            <Sessions
              sessions={sessions.map((s) => ({
                id: s.id,
                device: deviceName(s.userAgent),
                detail: `Last active ${day(s.updatedAt)}`,
                current: s.id === current?.session.id,
              }))}
            />
          </div>
        </Group>

        <Group>
          <SignOut wayBack={hasPassword || googleAccount !== null || passkeys.length > 0} admin={admin?.name.split(" ")[0] ?? null} />
        </Group>
      </PageBody>
    </>
  );
}
