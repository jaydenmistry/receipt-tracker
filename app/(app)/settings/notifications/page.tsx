import { desc, eq } from "drizzle-orm";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { DEFAULT_PREFS, type PrefKey } from "@/lib/notify/messages";
import { getVapidKeys } from "@/lib/notify/push";
import { requireUser } from "@/lib/session";
import { DeviceRow, PrefSwitches, ThisDevice } from "./PushControls";

export const metadata = { title: "Notifications" };

const PREF_ROWS: { key: PrefKey; label: string; description: string; adminOnly?: boolean }[] = [
  { key: "reviewNeeded", label: "A receipt needs a look", description: "When Claude isn't sure about one you added." },
  { key: "receiptFiled", label: "Receipt filed", description: "Every time one you added is filed. Off unless you want the confirmation." },
  { key: "budgetAlerts", label: "Budget alerts", description: "At 80% and 100% of a monthly budget." },
  { key: "returnReminders", label: "Return windows", description: "A week and two days before a return window closes." },
  { key: "warrantyReminders", label: "Warranties", description: "A month before a warranty ends." },
  { key: "monthlyReport", label: "Monthly report", description: "When last month's summary is ready." },
  { key: "systemAlerts", label: "System alerts", description: "Claude sign-in problems, usage limits, failed backups.", adminOnly: true },
];

/** "Chrome on Android" from a user agent string; good enough to tell devices apart. */
function deviceName(ua: string | null): string {
  if (!ua) return "Unknown device";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${browser} on ${os}`;
}

const day = (d: Date) => formatDate(d.toISOString().slice(0, 10));

export default async function NotificationsPage() {
  const user = await requireUser();
  const [prefsRow, devices, keys] = await Promise.all([
    db.query.notificationPrefs.findFirst({ where: eq(schema.notificationPrefs.userId, user.id) }),
    db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, user.id)).orderBy(desc(schema.pushSubscriptions.createdAt)),
    getVapidKeys(),
  ]);
  const rows = PREF_ROWS.filter((r) => !r.adminOnly || user.role === "admin").map((r) => ({
    key: r.key,
    label: r.label,
    description: r.description,
    checked: prefsRow ? prefsRow[r.key] : DEFAULT_PREFS[r.key],
  }));

  return (
    <>
      <PageHeader title="Notifications" back={{ href: "/settings", label: "Settings" }} />
      <PageBody>
        <div className="max-w-2xl space-y-4">
          <section className="card p-4">
            <h2 className="mb-3 font-semibold">This device</h2>
            <ThisDevice publicKey={keys.publicKey} />
          </section>

          <section className="card px-4 pt-3 pb-1">
            <h2 className="font-semibold">What to send</h2>
            <PrefSwitches rows={rows} />
          </section>

          {devices.length > 0 && (
            <section className="card px-4 pt-3 pb-1">
              <h2 className="font-semibold">Your devices</h2>
              <ul className="divide-y divide-line">
                {devices.map((d) => (
                  <DeviceRow
                    key={d.id}
                    id={d.id}
                    label={deviceName(d.userAgent)}
                    detail={[`Added ${day(d.createdAt)}`, d.lastSuccessAt && `last delivered ${day(d.lastSuccessAt)}`, d.failures > 0 && `${d.failures} failed`].filter(Boolean).join(" · ")}
                  />
                ))}
              </ul>
            </section>
          )}
        </div>
      </PageBody>
    </>
  );
}
