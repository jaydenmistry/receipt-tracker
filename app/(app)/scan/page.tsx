import { OpenSplits } from "@/components/OpenSplits";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { getCharge } from "@/lib/bank";
import { env } from "@/lib/env";
import { formatDate, money } from "@/lib/format";
import { openSplits } from "@/lib/photo/splits";
import { addedToday } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { getSetting } from "@/lib/settings";
import { ScanClient } from "./ScanClient";

export const metadata = { title: "Add receipt" };

export default async function ScanPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser("member");
  // Opened from a bank charge with no receipt: the photo is for that one.
  const { charge: chargeId } = await searchParams;
  const charge = typeof chargeId === "string" ? await getCharge(user.id, chargeId) : null;
  const [limitedUntil, ai, email, splits, today] = await Promise.all([
    getSetting("aiLimitedUntil"),
    getSetting("aiStatus"),
    getSetting("emailStatus"),
    openSplits(user.id),
    addedToday(user.id, env.timezone),
  ]);

  let aiNote: string | null = null;
  // The worker holds the credentials and reports what it can use; no report yet means it hasn't started.
  if (ai && !ai.configured) aiNote = "Receipts are only read quickly right now, so check the numbers on anything you add.";
  else if (limitedUntil && new Date(limitedUntil) > new Date()) {
    const at = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", weekday: "short", timeZone: env.timezone }).format(new Date(limitedUntil));
    aiNote = `New receipts get a quick read now, and a full one after ${at}.`;
  }

  return (
    <>
      <PageHeader title="Add receipt" />
      <PageBody className="space-y-6">
        <ScanClient
          key={charge?.id}
          today={today.list}
          at={today.at}
          charge={charge && charge.state !== "auto" && charge.state !== "confirmed" ? { id: charge.id, label: `${charge.store} · ${money(charge.cents)} · ${formatDate(charge.date)}` } : null}
          aiNote={aiNote}
          maxMb={Math.round(env.maxUploadBytes / 1_048_576)}
          // Only once the worker is actually reading the mailbox.
          forwardTo={env.imapAddress && email.lastCheckAt ? env.imapAddress : null}
          email={user.email}
        />
        {splits.length > 0 && (
          <div className="mx-auto max-w-xl">
            <OpenSplits splits={splits} />
          </div>
        )}
      </PageBody>
    </>
  );
}
