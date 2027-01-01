import { eq } from "drizzle-orm";
import { BadgeDollarSign, BellRing, Camera, CreditCard, PackageCheck } from "lucide-react";
import { Group, NavRow } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { formatDate, plural } from "@/lib/format";
import { addDays } from "@/lib/receipts/derive";
import { todayIso } from "@/lib/receipts/extract";
import { listReturns, type ReturnRow } from "@/lib/send-backs";
import { requireUser } from "@/lib/session";
import { trackedItems } from "../warranties/tracked";
import { PastItem, TrackedItem } from "../warranties/TrackedItem";
import { AddReturn } from "./AddReturn";
import { DropOffButton } from "./DropOffButton";
import { ReturnItem } from "./ReturnItem";

export const metadata = { title: "Returns" };

/** Finished ones shown before the rest is asked for. */
const RECENT = 5;

const STEPS = [
  [Camera, "Photograph the slip", "We read what it is, and by when it has to go back."],
  [PackageCheck, "Drop it off", "Photograph the paper they give you. It’s your proof."],
  [BadgeDollarSign, "Get the money", "If the refund takes too long, we say so, with everything you need to ask for it."],
] as const;

export default async function ReturnsPage() {
  const user = await requireUser();
  const today = todayIso();
  const editable = user.role !== "viewer";
  const [all, tracked, phones, banks] = await Promise.all([
    listReturns(user.id),
    trackedItems(user.id, today),
    db.$count(schema.pushSubscriptions, eq(schema.pushSubscriptions.userId, user.id)),
    db.$count(schema.bankConnections, eq(schema.bankConnections.userId, user.id)),
  ]);
  /** What would save them from having to look: reminders, and their card being watched. */
  const offers = all.some((x) => x.stage !== "done") ? { reminders: phones === 0, refunds: editable && env.plaid !== null && banks === 0 } : { reminders: false, refunds: false };
  const asking = all.filter((x) => x.asks);
  const rest = all.filter((x) => !x.asks);
  const toDrop = rest.filter((x) => x.stage === "to_drop");
  const waiting = rest.filter((x) => x.stage === "waiting");
  const done = rest.filter((x) => x.stage === "done");
  // Also the ones whose day has passed: they may well be in the car.
  const canDrop = all.filter((x) => x.stage === "to_drop").map((x) => ({ id: x.id, title: x.title, thumbId: x.thumbId, detail: [x.store, x.sendBy && `by ${formatDate(x.sendBy, "day")}`].filter(Boolean).join(" · ") }));
  const item = (x: ReturnRow) => <ReturnItem key={x.id} x={x} today={today} />;

  return (
    <>
      <PageHeader title="Returns" subtitle="What goes back to a store, until the money is here." back={{ href: "/more", label: "More" }} actions={editable && all.length > 0 && <AddReturn />} />
      <PageBody narrow className="space-y-6">
        {all.length === 0 && (
          <div className="card space-y-5 px-5 py-6">
            <ol className="space-y-4">
              {STEPS.map(([Icon, title, text]) => (
                <li key={title} className="flex items-start gap-3.5">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                    <Icon size={20} aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-body font-medium">{title}</span>
                    <span className="block text-callout text-ink-2">{text}</span>
                  </span>
                </li>
              ))}
            </ol>
            {editable && <AddReturn primary />}
          </div>
        )}

        {asking.length > 0 && (
          <Group title="To answer" id="g-asking">
            {asking.map(item)}
          </Group>
        )}

        {toDrop.length > 0 && (
          <Group title="To drop off" id="g-drop">
            {toDrop.map(item)}
          </Group>
        )}
        {editable && canDrop.length > 0 && (
          <DropOffButton items={canDrop} chosen={canDrop.length === 1 ? [canDrop[0]!.id] : []} userId={user.id} today={today} yesterday={addDays(today, -1)} className="btn-primary h-12 w-full text-body">
            {canDrop.length === 1 ? "I dropped it off" : "I dropped some off"}
          </DropOffButton>
        )}

        {waiting.length > 0 && (
          <Group title="Waiting for the refund" id="g-waiting">
            {waiting.map(item)}
          </Group>
        )}

        {(offers.reminders || offers.refunds) && (
          <Group>
            {offers.reminders && <NavRow href="/settings/notifications" icon={BellRing} tile="orange" label="Get reminders on your phone" detail="Before the last day, and when a refund is late" />}
            {offers.refunds && <NavRow href="/bank/connect?for=refunds" icon={CreditCard} tile="blue" label="Notice refunds on your card" detail="Nobody sees what else is on it" />}
          </Group>
        )}

        {tracked.windows.length > 0 && (
          <Group title="You can still return" id="g-windows" note="From your receipts, while the store still takes them back.">
            <ul className="divide-y divide-line px-4">
              {tracked.windows.map((r) => (
                <TrackedItem key={r.id} r={r} kind="return" today={today} editable={editable} />
              ))}
            </ul>
          </Group>
        )}

        {(done.length > 0 || tracked.pastWindows.length > 0) && (
          <Group title="Done" id="g-done">
            {done.slice(0, RECENT).map(item)}
            {done.length > RECENT && (
              <details className="group">
                <summary className="flex min-h-12 cursor-pointer list-none items-center px-4 text-body text-accent group-open:hidden [&::-webkit-details-marker]:hidden">Show {plural(done.length - RECENT, "earlier one", "earlier ones")}</summary>
                <div className="divide-y divide-line">{done.slice(RECENT).map(item)}</div>
              </details>
            )}
            {tracked.pastWindows.length > 0 && (
              <ul className="divide-y divide-line px-4">
                {tracked.pastWindows.map((r) => (
                  <PastItem key={r.id} r={r} editable={editable} />
                ))}
              </ul>
            )}
          </Group>
        )}
      </PageBody>
    </>
  );
}
