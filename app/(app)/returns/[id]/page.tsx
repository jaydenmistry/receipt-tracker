import { notFound, redirect } from "next/navigation";
import { PrivateBadge } from "@/components/Badges";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { formatDate, money, plural, relativeDays } from "@/lib/format";
import { addDays } from "@/lib/receipts/derive";
import { todayIso } from "@/lib/receipts/extract";
import { getReturn, listReturns, returnOfReceipt, type ReturnView } from "@/lib/send-backs";
import { proofFile } from "@/lib/send-backs/proof";
import { requireUser } from "@/lib/session";
import { Details } from "./Details";
import { NextStep } from "./NextStep";
import { ReturnPhotos } from "./ReturnPhotos";
import { type Step, Steps } from "./Steps";

export const metadata = { title: "Return" };

const by = (name: string | null) => (name ? ` by ${name.split(" ")[0]}` : "");

function stepsOf(x: ReturnView, today: string): Step[] {
  const amount = x.expectedCents ? money(x.expectedCents) : null;
  const added: Step = { title: x.slip.length || x.proof.length === 0 ? "Added" : "Receipt added", detail: `${formatDate(x.addedOn, "day")}${by(x.addedBy)}`, state: "done" };
  if (x.outcome === "kept") return [added, { title: "Kept after all", detail: `${formatDate(x.closedOn, "day")}${by(x.closedBy)}`, state: "done" }];
  const left = x.sendBy ? relativeDays(today, x.sendBy) : null;
  const drop: Step = x.droppedOn
    ? { title: "Dropped off", detail: `${formatDate(x.droppedOn, "day")}${by(x.droppedBy)}${x.hasProof ? "" : ". No proof yet: add what they gave you, or a screenshot of the email."}`, state: "done" }
    : x.outcome
      ? { title: "Sent back", state: "done" }
      : { title: "Drop it off", detail: [x.takeTo && `At ${x.takeTo}`, x.sendBy && `${x.takeTo ? "by" : "By"} ${formatDate(x.sendBy, "day")}`].filter(Boolean).join(" ") + (left !== null && left >= 0 ? ` · ${left === 0 ? "today" : left === 1 ? "tomorrow" : `${left} days left`}` : "") || null, state: "now" };
  const waited = x.droppedOn ? relativeDays(x.droppedOn, today) : 0;
  const money_: Step =
    x.outcome === "refunded"
      ? { title: `Refunded${x.refundedCents ? ` ${money(x.refundedCents)}` : ""}`, detail: `${formatDate(x.closedOn, "day")}${x.closedBy ? by(x.closedBy) : x.seenOn ? `, on ${x.seenOn}` : ""}${x.expectedCents && x.refundedCents && x.refundedCents < x.expectedCents ? `. That’s ${money(x.expectedCents - x.refundedCents)} less than it should be.` : ""}`, state: "done" }
      : x.outcome === "replaced"
        ? { title: "They sent another one", detail: `${formatDate(x.closedOn, "day")}${by(x.closedBy)}`, state: "done" }
        : x.outcome === "given_up"
          ? { title: "No refund", detail: `Stopped waiting ${formatDate(x.closedOn, "day")}${by(x.closedBy)}`, state: "done" }
          : x.droppedOn
            ? { title: "Waiting for the refund", detail: [amount, waited > 0 ? `${plural(waited, "day")} so far` : "since today"].filter(Boolean).join(" · "), state: "now" }
            : { title: "Refund", detail: amount, state: "next" };
  return [added, drop, money_];
}

export default async function ReturnPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const x = await getReturn(user.id, id);
  if (!x) {
    // A drop-off receipt that went with another return since.
    const other = await returnOfReceipt(user.id, id);
    if (other && other !== id) redirect(`/returns/${other}`);
    notFound();
  }
  const editable = user.role !== "viewer";
  const today = todayIso();
  // For "I dropped it off": whatever else was in the car.
  const toDrop = editable && x.stage === "to_drop" ? (await listReturns(user.id)).filter((y) => y.stage === "to_drop") : [];
  const items = [...toDrop.filter((y) => y.id === x.id), ...toDrop.filter((y) => y.id !== x.id)].map((y) => ({ id: y.id, title: y.title, thumbId: y.thumbId, detail: [y.store, y.sendBy && `by ${formatDate(y.sendBy, "day")}`].filter(Boolean).join(" · ") }));
  const file = proofFile(x);

  return (
    <>
      <PageHeader
        title={x.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {x.store ? `Back to ${x.store}` : x.asks === "which" && x.takeTo ? `From ${x.takeTo}` : "Going back to a store"}
            {x.isPrivate && <PrivateBadge />}
          </span>
        }
        back={{ href: "/returns", label: "Returns" }}
      />
      <PageBody narrow className="space-y-6">
        {editable && (x.asks === "ask" || x.asks === "late" || x.asks === "which" || x.asks === "again" || x.asks === "overdue") && <NextStep x={x} items={items} file={file} userId={user.id} today={today} yesterday={addDays(today, -1)} />}
        <Steps steps={stepsOf(x, today)} />
        {editable && !x.asks && <NextStep x={x} items={items} file={file} userId={user.id} today={today} yesterday={addDays(today, -1)} />}
        <ReturnPhotos id={x.id} slip={x.slip} proof={x.proof} went={x.droppedOn !== null} editable={editable} />
        <Details x={x} file={file} editable={editable} />
      </PageBody>
    </>
  );
}
