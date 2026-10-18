import { ArrowLeft, Loader2, ShieldCheck, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrivateBadge, StatusBadge } from "@/components/Badges";
import { PageBody } from "@/components/PageHeader";
import { env } from "@/lib/env";
import { centsToInput, formatDate, money } from "@/lib/format";
import { canEdit } from "@/lib/receipts/access";
import { categoryOptions, getReceiptDetail, householdPeople } from "@/lib/receipts/queries";
import { reasonLabel } from "@/lib/review";
import { requireUser } from "@/lib/session";
import { AutoRefresh } from "./AutoRefresh";
import { DuplicateBanner } from "./DuplicateBanner";
import { ReceiptEditor } from "./ReceiptEditor";
import { ReceiptPages } from "./ReceiptPages";
import { TrackPurchaseForm, WarrantyToggle } from "../../warranties/WarrantyControls";

export const metadata = { title: "Receipt" };

const EVENT_TEXT: Record<string, string> = {
  created: "Uploaded",
  extracted: "Read by Claude",
  ocr_fallback: "Read with local OCR",
  edited: "Edited",
  reviewed: "Checked and filed",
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
  const [cats, people] = await Promise.all([categoryOptions(), householdPeople()]);
  const editable = canEdit(receipt, user);
  const pages = files.filter((f) => f.kind === "page");
  const pdf = files.find((f) => f.kind === "pdf");
  const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: env.timezone });

  return (
    <PageBody className="pt-4 lg:pt-8">
      {receipt.status === "processing" && <AutoRefresh />}
      <div className="mb-4 flex items-center gap-2">
        <Link href="/receipts" className="btn-ghost -ml-2 px-2" aria-label="Back to receipts">
          <ArrowLeft size={20} />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2 truncate text-2xl font-semibold tracking-tight">
            {receipt.merchantName ?? (receipt.status === "processing" ? "Reading receipt…" : "Unknown store")}
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
            <span>{formatDate(receipt.purchaseDate, "long")}</span>
            <span className="tnum font-medium text-ink">{money(receipt.totalCents)}</span>
            <StatusBadge status={receipt.status} />
            {receipt.visibility === "private" && <PrivateBadge />}
          </p>
        </div>
      </div>

      {receipt.status === "processing" && (
        <div className="mb-4 flex items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-sm text-ink">
          <Loader2 size={18} className="shrink-0 animate-spin text-accent" />
          Claude is reading this receipt. This page updates by itself.
        </div>
      )}
      {receipt.status === "needs_review" && receipt.reviewReasons.length > 0 && (
        <div className="mb-4 rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn">
          <p className="flex items-center gap-2 font-medium">
            <TriangleAlert size={17} /> Please check this one
          </p>
          <ul className="mt-1 list-disc pl-8">
            {receipt.reviewReasons.map((r) => (
              <li key={r}>{reasonLabel(r)}</li>
            ))}
          </ul>
          {receipt.lastError && <p className="mt-1 pl-6 text-xs opacity-80">{receipt.lastError}</p>}
        </div>
      )}
      {receipt.status === "failed" && (
        <div className="mb-4 rounded-2xl bg-bad-soft px-4 py-3 text-sm text-bad">Couldn&apos;t process this upload. {receipt.lastError}</div>
      )}
      {duplicateOf && (
        <DuplicateBanner
          receiptId={receipt.id}
          editable={editable}
          other={{ id: duplicateOf.id, merchant: duplicateOf.merchantName, date: formatDate(duplicateOf.purchaseDate), total: money(duplicateOf.totalCents) }}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="min-w-0 lg:sticky lg:top-6 lg:self-start">
          <ReceiptPages pages={pages.map((p) => ({ id: p.id, pageNo: p.pageNo, width: p.width, height: p.height }))} pdfId={pdf?.id ?? null} />
        </div>

        <div className="min-w-0 space-y-6">
          <ReceiptEditor
            key={`${receipt.status}-${receipt.extractedAt?.getTime() ?? 0}`}
            editable={editable}
            status={receipt.status}
            currentUserId={user.id}
            categories={cats}
            people={people.map((p) => ({ id: p.id, name: p.name }))}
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
          />

          {warranties.length > 0 && (
            <section className="card p-4">
              <h2 className="mb-2 flex items-center gap-2 font-semibold">
                <ShieldCheck size={18} className="text-accent" /> Warranty &amp; returns
              </h2>
              <ul className="divide-y divide-line text-sm">
                {warranties.map((w) => (
                  <li key={w.id} className={`flex flex-wrap items-center justify-between gap-x-4 py-1.5 ${w.status !== "active" ? "text-ink-3" : ""}`}>
                    <span className="font-medium">{w.itemName}</span>
                    <span className="flex items-center gap-1 text-ink-2">
                      {w.returnBy && <>Return by {formatDate(w.returnBy)}</>}
                      {w.returnBy && w.warrantyUntil && " · "}
                      {w.warrantyUntil && <>Warranty to {formatDate(w.warrantyUntil)}</>}
                      {editable && <WarrantyToggle id={w.id} closed={w.status !== "active"} />}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {editable && receipt.status !== "processing" && (
            <TrackPurchaseForm
              receiptId={receipt.id}
              defaultName={receipt.merchantName ? `Purchase at ${receipt.merchantName}` : "Purchase"}
              defaultReturnBy={receipt.returnBy ?? ""}
            />
          )}

          <section className="px-1">
            <h2 className="mb-2 text-sm font-semibold text-ink-2">Activity</h2>
            <ol className="space-y-1.5 border-l border-line pl-4 text-sm">
              {events.map((e) => {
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
                    <span className="ml-2 text-xs text-ink-3">{when.format(e.createdAt)}</span>
                  </li>
                );
              })}
            </ol>
            {receipt.aiModel && (
              <p className="mt-3 text-xs text-ink-3">
                Read by {receipt.aiModel} via {receipt.aiProvider === "api" ? "the API" : "your Claude plan"}.
              </p>
            )}
          </section>
        </div>
      </div>
    </PageBody>
  );
}
