import { Loader2, ShieldCheck, TriangleAlert } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { Group } from "@/components/Grouped";
import { cardHolder, cardNames, receiptCharges } from "@/lib/bank";
import { env } from "@/lib/env";
import { centsToInput, formatDate, money } from "@/lib/format";
import { questionsFor } from "@/lib/questions";
import { todayIso } from "@/lib/receipts/extract";
import { categoryOptions, getReceiptDetail } from "@/lib/receipts/queries";
import { reasonLabel } from "@/lib/review";
import { ASKS, purchaseOffers, returnsAround } from "@/lib/returns";
import { returnOfReceipt } from "@/lib/send-backs";
import { requireUser } from "@/lib/session";
import { asStarted, canPick, coverOf, loadPeople, loadSplits, payerOf, splitInput, theirFriend, toOption } from "@/lib/split";
import { shareOut, type SplitMode, userWho, type Who } from "@/lib/split/shares";
import { withHistory } from "@/lib/stores";
import { AutoRefresh } from "./AutoRefresh";
import { ChargeRow } from "./ChargeRow";
import { DuplicateBanner } from "./DuplicateBanner";
import { ReceiptView } from "./ReceiptView";
import { GivenBack, ReturnOf } from "./ReturnRows";
import { TrackAgain, TrackingButtons, TrackPurchaseForm } from "../../warranties/WarrantyControls";

export const metadata = { title: "Receipt" };

/** Activity entries shown before "Show N earlier". */
const RECENT_EVENTS = 5;

const EVENT_TEXT: Record<string, string> = {
  created: "Uploaded",
  extracted: "Read",
  ocr_fallback: "Read quickly",
  edited: "Edited",
  reviewed: "Checked and filed",
  unreviewed: "Put back to check",
  reread: "Sent to be read again",
  retaken: "Took a new photo",
  return_linked: "Matched to its purchase",
  return_unlinked: "Taken off its purchase",
  answered: "Answered a question",
  unanswered: "Took an answer back",
  split: "Said who it’s for",
  not_duplicate: "Marked as not a duplicate",
  deleted: "Deleted",
  restored: "Restored",
};

export default async function ReceiptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const { id } = await params;
  const detail = await getReceiptDetail(user.id, id);
  if (!detail) {
    // It was read as a slip for something going back.
    const back = await returnOfReceipt(user.id, id);
    if (back) redirect(`/returns/${back}`);
    notFound();
  }
  const { receipt, files, items, events, warranties, duplicateOf } = detail;
  // Something a question can settle: ask it, rather than opening the whole editor. "Edit everything" comes back here.
  const hasPurchases = receipt.reviewReasons.includes(ASKS) && ((await purchaseOffers(user.id, [receipt.id])).get(receipt.id) ?? []).length > 0;
  if (user.role !== "viewer" && !(await searchParams).edit && questionsFor({ ...receipt, reasons: receipt.reviewReasons, hasOther: duplicateOf !== null, hasPurchases }).length > 0) redirect(`/review?id=${receipt.id}`);
  const [cats, people, splits, holder, charges, cards, tracked, around] = await Promise.all([
    categoryOptions(),
    loadPeople(),
    loadSplits([receipt.id]),
    cardHolder(receipt.cardLast4),
    receiptCharges(user.id, receipt.id),
    cardNames(user.id),
    withHistory(
      user.id,
      items.map((i) => i.productId),
    ),
    returnsAround(user.id, receipt.id, receipt.returnOfId),
  ]);
  const isReturn = (receipt.totalCents ?? 0) < 0 || items.some((i) => i.returned);
  const cameBack = new Set(around.back.flatMap((x) => x.lines));
  const editable = user.role !== "viewer"; // it was found, so they can see it
  const today = todayIso();
  const split = splits.get(receipt.id);
  const toSee = (who: Who) => !theirFriend(people.get(who), user.id);
  const forWho = (split?.people ?? (receipt.ownerId ? [{ who: userWho(receipt.ownerId), cents: null }] : [])).filter((p) => toSee(p.who));
  const shares = split && receipt.totalCents !== null ? shareOut(splitInput({ ...receipt, totalCents: receipt.totalCents }, split, items)) : null;
  const payer = payerOf(receipt);
  const on = new Set([payer, ...forWho.flatMap((p) => [p.who, ...(p.coveredBy ?? [])])]);
  const open = asStarted(receipt, split, people);
  const pages = files.filter((f) => f.kind === "page");
  const pdf = files.find((f) => f.kind === "pdf");
  const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: env.timezone });

  const banners = (
    <>
      {receipt.status === "processing" && <AutoRefresh />}
      {receipt.status === "processing" && (
        <div className="mb-4 flex items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-callout text-ink">
          <Loader2 size={18} className="shrink-0 animate-spin text-accent" aria-hidden />
          We’re reading this receipt. This page updates by itself.
        </div>
      )}
      {receipt.status === "needs_review" && receipt.reviewReasons.length > 0 && (
        <div className="mb-4 rounded-2xl bg-warn-soft px-4 py-3 text-callout text-warn">
          <p className="flex items-center gap-2 font-semibold">
            <TriangleAlert size={17} aria-hidden /> Please check this one
          </p>
          <ul className="mt-1 list-disc pl-8">
            {receipt.reviewReasons.map((r) => (
              <li key={r}>{reasonLabel(r)}</li>
            ))}
          </ul>
          {receipt.lastError && <p className="mt-1 pl-6 text-footnote opacity-80">{receipt.lastError}</p>}
        </div>
      )}
      {receipt.status === "failed" && (
        <div className="mb-4 rounded-2xl bg-bad-soft px-4 py-3 text-callout text-bad">Couldn&apos;t process this upload. {receipt.lastError}</div>
      )}
      {duplicateOf && (
        <DuplicateBanner
          receiptId={receipt.id}
          editable={editable}
          other={{ id: duplicateOf.id, merchant: duplicateOf.merchantName, date: formatDate(duplicateOf.purchaseDate), total: money(duplicateOf.totalCents) }}
        />
      )}
    </>
  );

  const eventItem = (e: (typeof events)[number]) => {
    const d = (e.data ?? {}) as Record<string, unknown>;
    const extra =
      e.type === "extracted" && typeof d.confidence === "number"
        ? ` · ${Math.round(d.confidence * 100)}% sure`
        : e.type === "edited" && Array.isArray(d.changed) && d.changed.length
          ? ` · ${d.changed.join(", ")}`
          : e.type === "created" && typeof d.source === "string"
            ? ` · ${d.source}`
            : "";
    return (
      <li key={e.id} className="text-ink-2">
        <span className="text-ink">{EVENT_TEXT[e.type] ?? e.type}</span>
        {e.userName && <> by {e.userName}</>}
        {extra}
        <span className="ml-2 text-footnote text-ink-3">{when.format(e.createdAt)}</span>
      </li>
    );
  };

  return (
    <ReceiptView
      key={`${receipt.status}-${receipt.extractedAt?.getTime() ?? 0}`}
      editable={editable}
      canMakePrivate={receipt.ownerId === user.id || receipt.uploadedById === user.id}
      status={receipt.status}
      reviewReasons={receipt.reviewReasons}
      currentUserId={user.id}
      categories={cats.map((c) => ({ id: c.id, name: c.name, depth: c.depth, taxType: c.taxType, icon: c.icon, color: c.color }))}
      split={{
        payer,
        payerKnown: receipt.paidById !== null,
        suggestedPayer: receipt.paidById || !holder ? payer : userWho(holder),
        mode: (receipt.splitMode ?? "even") as SplitMode,
        people: forWho,
        shares: shares ? [...shares.parts].filter(([who]) => toSee(who)).map(([who, cents]) => ({ who, cents })) : [],
        fixed: split !== undefined && forWho.length < split.people.length,
        off: shares?.off ?? false,
        open,
        alone: open && receipt.uploadedById === user.id,
        cover: coverOf(user.id, people)?.who ?? null,
        everyone: [...people.values()].filter((p) => canPick(p, user.id) || on.has(p.who)).map(toOption),
      }}
      splitItems={items.map((i) => ({ id: i.id, name: i.normalizedName ?? i.description, cents: i.totalCents, who: (split?.lines.get(i.id) ?? []).filter(toSee) }))}
      pages={pages.map((p) => ({ id: p.id, pageNo: p.pageNo, width: p.width, height: p.height }))}
      pdfId={pdf?.id ?? null}
      canRetake={editable && receipt.status !== "processing" && !pdf && pages.every((p) => p.displayKey !== p.originalKey)}
      checked={receipt.reviewedAt !== null}
      returned={items.filter((i) => i.returned || cameBack.has(i.id)).map((i) => i.id)}
      banners={banners}
      cards={Object.fromEntries(cards)}
      storeId={receipt.merchantId && receipt.purchaseDate && receipt.totalCents !== null && ["filed", "needs_review"].includes(receipt.status) ? receipt.merchantId : null}
      histories={Object.fromEntries(items.flatMap((i) => (i.productId && tracked.has(i.productId) && i.totalCents > 0 ? [[i.id, i.productId]] : [])))}
      initial={{
        id: receipt.id,
        merchantName: receipt.merchantName ?? "",
        purchaseDate: receipt.purchaseDate ?? "",
        subtotal: centsToInput(receipt.subtotalCents),
        tax: centsToInput(receipt.taxCents),
        tip: centsToInput(receipt.tipCents),
        fees: centsToInput(receipt.feesCents),
        discount: centsToInput(receipt.discountCents),
        total: centsToInput(receipt.totalCents),
        paymentMethod: (receipt.paymentMethod ?? "") as never,
        cardLast4: receipt.cardLast4 ?? "",
        categoryId: receipt.categoryId,
        taxType: receipt.taxType,
        visibility: receipt.visibility as "household" | "private",
        notes: receipt.notes ?? "",
        returnBy: receipt.returnBy ?? "",
        items: items.map((i) => ({
          id: i.id,
          description: i.description,
          normalizedName: i.normalizedName,
          quantity: i.quantity,
          total: centsToInput(i.totalCents),
          categoryId: i.categoryId,
          taxType: i.taxType,
        })),
        markReviewed: false,
        learnRule: false,
      }}
    >
      {isReturn && receipt.status !== "processing" && <ReturnOf id={receipt.id} purchase={around.of} editable={editable} />}
      {around.back.length > 0 && <GivenBack returns={around.back.map(({ id, merchantName, date, totalCents }) => ({ id, merchantName, date, totalCents }))} />}
      {charges.length > 0 && (
        <Group title={charges.length > 1 ? "Bank charges" : "Bank charge"} id="g-charge">
          {charges.map((c) => (
            <ChargeRow key={c.id} id={c.id} receiptId={receipt.id} account={c.account} date={formatDate(c.date)} amount={c.cents < 0 ? `+${money(-c.cents)}` : money(c.cents)} description={c.description} editable={editable} />
          ))}
        </Group>
      )}
      {warranties.length > 0 && (
        <Group title="Warranty and returns" id="g-warranty">
          {warranties.map((w) => {
            const back = w.wentBack || w.status === "returned";
            const over = back || w.status !== "active";
            const canGoBack = !over && w.returnBy !== null && w.returnBy >= today && !w.returnClosedAt;
            return (
              <div key={w.id} className={`space-y-2.5 px-4 py-2.5 ${over ? "text-ink-3" : ""}`}>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <span className="flex min-w-0 items-center gap-2 text-body">
                    <ShieldCheck size={17} className="shrink-0 text-accent" aria-hidden />
                    <span className="min-w-0">{w.itemName}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 text-callout text-ink-2">
                    {back ? "Returned" : [w.returnBy && !w.returnClosedAt && `Return by ${formatDate(w.returnBy, "day")}`, w.warrantyUntil && `Warranty until ${formatDate(w.warrantyUntil, "month")}`].filter(Boolean).join(" · ")}
                    {editable && !w.wentBack && over && <TrackAgain id={w.id} />}
                    {editable && !over && !canGoBack && <TrackingButtons id={w.id} part="warranty" />}
                  </span>
                </div>
                {editable && canGoBack && <TrackingButtons id={w.id} part="return" />}
              </div>
            );
          })}
        </Group>
      )}
      {editable && receipt.status !== "processing" && !((receipt.totalCents ?? 0) < 0) && (
        <TrackPurchaseForm
          receiptId={receipt.id}
          defaultName={receipt.merchantName ? `Purchase at ${receipt.merchantName}` : "Purchase"}
          defaultReturnBy={receipt.returnBy ?? ""}
        />
      )}

      <section aria-labelledby="g-activity">
        <h2 id="g-activity" className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">
          Activity
        </h2>
        <ol className="ml-4 space-y-1.5 border-l border-line pl-4 text-callout">{events.slice(0, RECENT_EVENTS).map(eventItem)}</ol>
        {events.length > RECENT_EVENTS && (
          // The latest few, then the rest on request: a long history shouldn't push everything below it out of reach.
          <details className="group">
            <summary className="hit ml-4 inline-flex min-h-11 cursor-pointer list-none items-center gap-1 pl-4 text-callout text-accent [&::-webkit-details-marker]:hidden">
              <span className="group-open:hidden">Show {events.length - RECENT_EVENTS} earlier</span>
              <span className="hidden group-open:inline">Show fewer</span>
            </summary>
            <ol className="ml-4 space-y-1.5 border-l border-line pl-4 text-callout">{events.slice(RECENT_EVENTS).map(eventItem)}</ol>
          </details>
        )}
        {user.role === "admin" && receipt.aiModel && (
          <p className="mt-3 px-4 text-footnote text-ink-3">
            Read by {receipt.aiModel} via {receipt.aiProvider === "api" ? "the API" : "your Claude plan"}.
          </p>
        )}
      </section>
    </ReceiptView>
  );
}
