import { eq } from "drizzle-orm";
import { Camera, type LucideIcon, Share } from "lucide-react";
import { Group } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { installLink } from "@/lib/shortcut/link";
import { ShortcutSetup, TurnOff } from "./ShortcutSetup";

export const metadata = { title: "iPhone Shortcut" };

function Way({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
        <Icon size={20} aria-hidden />
      </span>
      <div className="min-w-0">
        <h3 className="text-body font-medium">{title}</h3>
        <p className="mt-0.5 text-callout text-ink-2">{children}</p>
      </div>
    </div>
  );
}

export default async function ShortcutPage() {
  const user = await requireUser("member");
  const key = await db.query.uploadKeys.findFirst({ where: eq(schema.uploadKeys.userId, user.id) });

  return (
    <>
      <PageHeader title="iPhone Shortcut" subtitle="Add receipts without opening the app" back={{ href: "/settings", label: "Settings" }} />
      <PageBody narrow className="space-y-6">
        <Group title="What it does" id="g-ways">
          <Way icon={Share} title="Share photos and PDFs">
            In any app, tap Share, then Add to Receipts. Send as many as you like: each becomes its own receipt.
          </Way>
          <Way icon={Camera} title="Take a photo">
            Press the Action button, or tap the Shortcut, and the camera opens.
          </Way>
        </Group>

        <ShortcutSetup hasLink={Boolean(key)} install={installLink(env.appUrl)} host={new URL(env.appUrl).host} />

        {key && (
          <Group title="Your link" id="g-link" note="Lost your iPhone? Turn it off, so nobody can add receipts as you.">
            <TurnOff lastUsed={key.lastUsedAt ? formatDate(key.lastUsedAt.toISOString().slice(0, 10)) : "Not yet"} />
          </Group>
        )}
      </PageBody>
    </>
  );
}
