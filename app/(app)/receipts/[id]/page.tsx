import { Loader2, ShieldCheck, TriangleAlert } from "lucide-react";
import { notFound } from "next/navigation";
import { Group } from "@/components/Grouped";
import { cardNames, receiptCharges } from "@/lib/bank";
import { env } from "@/lib/env";
import { centsToInput, formatDate, money } from "@/lib/format";
import { canEdit } from "@/lib/receipts/access";
import { categoryOptions, getReceiptDetail, householdPeople } from "@/lib/receipts/queries";
import { reasonLabel } from "@/lib/review";
import { requireUser } from "@/lib/session";
import { withHistory } from "@/lib/stores";
import { AutoRefresh } from "./AutoRefresh";
import { ChargeRow } from "./ChargeRow";
import { DuplicateBanner } from "./DuplicateBanner";
import { ReceiptView } from "./ReceiptView";
import { TrackPurchaseForm, WarrantyToggle } from "../../warranties/WarrantyControls";

export const metadata = { title: "Receipt" };

/** Activity entries shown before "Show N earlier". */
const RECENT_EVENTS = 5;

const EVENT_TEXT: Record<string, string> = {
  created: "Uploaded",
  extracted: "Read by Claude",
  ocr_fallback: "Read with local OCR",
  edited: "Edited",
  reviewed: "Checked and filed",
  unreviewed: "Put back to check",
  reread: "Sent back to Claude",
  not_duplicate: "Marked as not a duplicate",
  deleted: "Deleted",
  restored: "Restored",
};

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const detail = await getReceiptDetail(user.id, id);
  if (!detail) notFound();
  const { receipt, files, items, events, warranties, duplicateOf } = detail;
  const [cats, people, charges, cards, tracked] = await Promise.all([
    categoryOptions(),
    householdPeople(),
    receiptCharges(user.id, receipt.id),
    cardNames(user.id),
    withHistory(
      user.id,
      items.map((i) => i.productId),
    ),
  ]);
  const editable = canEdit(receipt, user);
  const pages = files.filter((f) => f.kind === "page");
  const pdf = files.find((f) => f.kind === "pdf");
  const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: env.timezone });

  const banners = (
    <>
      {receipt.status === "processing" && <AutoRefresh />}
      {receipt.status === "processing" && (
        <div className="mb-4 flex items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-callout text-ink">
          <Loader2 size={18} className="shrink-0 animate-spin text-accent" aria-hidden />
          Claude is reading this receipt. This page updates by itself.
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
      people={people.map((p) => ({ id: p.id, name: p.name }))}
      pages={pages.map((p) => ({ id: p.id, pageNo: p.pageNo, width: p.width, height: p.height }))}
      pdfId={pdf?.id ?? null}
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
        discount: centsToInput(receipt.discountCents),
        total: centsToInput(receipt.totalCents),
        paymentMethod: (receipt.paymentMethod ?? "") as never,
        cardLast4: receipt.cardLast4 ?? "",
        categoryId: receipt.categoryId,
        taxType: receipt.taxType,
        ownerId: receipt.ownerId,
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
      {charges.length > 0 && (
        <Group title={charges.length > 1 ? "Bank charges" : "Bank charge"} id="g-charge">
          {charges.map((c) => (
            <ChargeRow key={c.id} id={c.id} receiptId={receipt.id} account={c.account} date={formatDate(c.date)} amount={c.cents < 0 ? `+${money(-c.cents)}` : money(c.cents)} description={c.description} editable={editable} />
          ))}
        </Group>
      )}
      {warranties.length > 0 && (
        <Group title="Warranty and returns" id="g-warranty">
          {warranties.map((w) => (
            <div key={w.id} className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 ${w.status !== "active" ? "text-ink-3" : ""}`}>
              <span className="flex items-center gap-2 text-body">
                <ShieldCheck size={17} className="shrink-0 text-accent" aria-hidden />
                {w.itemName}
              </span>
              <span className="flex items-center gap-1 text-callout text-ink-2">
                {w.returnBy && <>Return by {formatDate(w.returnBy)}</>}
                {w.returnBy && w.warrantyUntil && " · "}
                {w.warrantyUntil && <>Warranty to {formatDate(w.warrantyUntil)}</>}
                {editable && <WarrantyToggle id={w.id} closed={w.status !== "active"} />}
              </span>
            </div>
          ))}
        </Group>
      )}
      {editable && receipt.status !== "processing" && (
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
        {receipt.aiModel && (
          <p className="mt-3 px-4 text-footnote text-ink-3">
            Read by {receipt.aiModel} via {receipt.aiProvider === "api" ? "the API" : "your Claude plan"}.
          </p>
        )}
      </section>
    </ReceiptView>
  );
}
