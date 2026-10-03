import { PageBody, PageHeader } from "@/components/PageHeader";
import { env } from "@/lib/env";
import { householdPeople } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { getSetting } from "@/lib/settings";
import { ScanClient } from "./ScanClient";

export const metadata = { title: "Add receipt" };

export default async function ScanPage() {
  const user = await requireUser("member");
  const [people, limitedUntil, ai, email] = await Promise.all([householdPeople(), getSetting("aiLimitedUntil"), getSetting("aiStatus"), getSetting("emailStatus")]);

  let aiNote: string | null = null;
  // The worker holds the credentials and reports what it can use; no report yet means it hasn't started.
  if (ai && !ai.configured) aiNote = "Claude isn't set up, so receipts are read with basic on-device OCR. Check the numbers before filing.";
  else if (limitedUntil && new Date(limitedUntil) > new Date()) {
    const at = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", weekday: "short", timeZone: env.timezone }).format(new Date(limitedUntil));
    aiNote = `Claude has hit its usage limit until ${at}. New receipts get a quick OCR read now and a full read after that.`;
  }

  return (
    <>
      <PageHeader title="Add receipt" subtitle="Snap it, upload it, or share it from another app." />
      <PageBody>
        <ScanClient
          currentUserId={user.id}
          people={people.filter((p) => p.role !== "viewer").map((p) => ({ id: p.id, name: p.name, color: p.color }))}
          aiNote={aiNote}
          maxMb={Math.round(env.maxUploadBytes / 1_048_576)}
          // Only once the worker is actually reading the mailbox.
          forwardTo={env.imapAddress && email.lastCheckAt ? env.imapAddress : null}
        />
      </PageBody>
    </>
  );
}
