import { OpenSplits } from "@/components/OpenSplits";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { getCharge } from "@/lib/bank";
import { env } from "@/lib/env";
import { formatDate, money } from "@/lib/format";
import { getSplit, openSplits } from "@/lib/photo/splits";
import { receiptStatuses } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { getSetting } from "@/lib/settings";
import { peopleToPick } from "@/lib/split";
import { ScanClient } from "./ScanClient";

export const metadata = { title: "Add receipt" };

export default async function ScanPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser("member");
  // Opened from a bank charge with no receipt: the photo is for that one.
  const { charge: chargeId, added: addedId } = await searchParams;
  const charge = typeof chargeId === "string" ? await getCharge(user.id, chargeId) : null;
  const [people, limitedUntil, ai, email, splits, added] = await Promise.all([
    peopleToPick(user.id),
    getSetting("aiLimitedUntil"),
    getSetting("aiStatus"),
    getSetting("emailStatus"),
    openSplits(user.id),
    // Back from cutting up a photo: what came out of it.
    typeof addedId === "string" && /^[0-9a-f-]{36}$/.test(addedId) ? getSplit(user.id, addedId) : null,
  ]);
  const statuses = new Map((await receiptStatuses(user.id, added?.receiptIds ?? [])).map((x) => [x.id, x]));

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
      <PageBody className="space-y-6">
        <ScanClient
          key={charge?.id ?? added?.id}
          added={(added?.receiptIds ?? []).flatMap((x) => statuses.get(x) ?? [])}
          currentUserId={user.id}
          charge={charge && charge.state !== "auto" && charge.state !== "confirmed" ? { id: charge.id, label: `${charge.store} · ${money(charge.cents)} · ${formatDate(charge.date)}` } : null}
          people={people}
          aiNote={aiNote}
          maxMb={Math.round(env.maxUploadBytes / 1_048_576)}
          // Only once the worker is actually reading the mailbox.
          forwardTo={env.imapAddress && email.lastCheckAt ? env.imapAddress : null}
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
