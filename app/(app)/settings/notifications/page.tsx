import { desc, eq } from "drizzle-orm";
import { Group } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { deviceName } from "@/lib/device";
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
      <PageBody className="max-w-2xl space-y-6">
        <Group title="This device" id="g-device">
          <div className="p-4">
            <ThisDevice publicKey={keys.publicKey} />
          </div>
        </Group>

        <Group title="What to send" id="g-prefs">
          <div className="px-4 py-1">
            <PrefSwitches rows={rows} />
          </div>
        </Group>

        {devices.length > 0 && (
          <Group title="Your devices" id="g-devices">
            <ul className="divide-y divide-line px-4">
              {devices.map((d) => (
                <DeviceRow
                  key={d.id}
                  id={d.id}
                  label={deviceName(d.userAgent)}
                  detail={[`Added ${day(d.createdAt)}`, d.lastSuccessAt && `last delivered ${day(d.lastSuccessAt)}`, d.failures > 0 && `${d.failures} failed`].filter(Boolean).join(" · ")}
                />
              ))}
            </ul>
          </Group>
        )}
      </PageBody>
    </>
  );
}
