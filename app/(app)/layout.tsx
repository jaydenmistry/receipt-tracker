import { AppShell } from "@/components/AppShell";
import { env } from "@/lib/env";
import { reviewCount } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { getSetting } from "@/lib/settings";
import { peopleToPick } from "@/lib/split";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const canEdit = user.role !== "viewer";
  // Receipts can be added from any page, so what that takes is here.
  const [n, people, email] = await Promise.all([canEdit ? reviewCount(user.id) : 0, canEdit ? peopleToPick(user.id) : [], getSetting("emailStatus")]);
  return (
    <AppShell
      user={{ id: user.id, name: user.name, role: user.role, color: user.color }}
      reviewCount={n}
      tour={!user.tourSeen}
      adding={{
        people,
        maxMb: Math.round(env.maxUploadBytes / 1_048_576),
        // Only once the worker is actually reading the mailbox.
        forwardTo: env.imapAddress && email.lastCheckAt ? env.imapAddress : null,
      }}
    >
      {children}
    </AppShell>
  );
}
