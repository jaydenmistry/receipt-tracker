import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { Loader2 } from "lucide-react";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { plural } from "@/lib/format";
import { visibleTo } from "@/lib/receipts/access";
import { requireUser } from "@/lib/session";
import { AutoRefresh } from "../receipts/[id]/AutoRefresh";
import { ReviewStack, type ReviewItem } from "./ReviewStack";

export const metadata = { title: "Review" };

export default async function ReviewPage() {
  const user = await requireUser("member");
  const r = schema.receipts;
  const c = schema.categories;
  const [queue, [reading]] = await Promise.all([
    db
      .select({
        id: r.id,
        status: r.status,
        merchantName: r.merchantName,
        purchaseDate: r.purchaseDate,
        totalCents: r.totalCents,
        subtotalCents: r.subtotalCents,
        taxCents: r.taxCents,
        reviewReasons: r.reviewReasons,
        categoryName: c.name,
        categoryIcon: c.icon,
        categoryColor: c.color,
      })
      .from(r)
      .leftJoin(c, eq(c.id, r.categoryId))
      .where(and(visibleTo(user.id), inArray(r.status, ["needs_review", "failed"])))
      .orderBy(asc(r.createdAt))
      .limit(200),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(r)
      .where(and(visibleTo(user.id), eq(r.status, "processing"))),
  ]);

  const ids = queue.map((q) => q.id);
  const [files, sums] = ids.length
    ? await Promise.all([
        db
          .select({ id: schema.receiptFiles.id, receiptId: schema.receiptFiles.receiptId, pageNo: schema.receiptFiles.pageNo, width: schema.receiptFiles.width, height: schema.receiptFiles.height })
          .from(schema.receiptFiles)
          .where(and(inArray(schema.receiptFiles.receiptId, ids), eq(schema.receiptFiles.kind, "page")))
          .orderBy(asc(schema.receiptFiles.pageNo)),
        db
          .select({ receiptId: schema.lineItems.receiptId, n: sql<number>`count(*)::int`, cents: sql<number>`coalesce(sum(${schema.lineItems.totalCents}), 0)::int` })
          .from(schema.lineItems)
          .where(inArray(schema.lineItems.receiptId, ids))
          .groupBy(schema.lineItems.receiptId),
      ])
    : [[], []];

  const items: ReviewItem[] = queue.map((q) => {
    const sum = sums.find((s) => s.receiptId === q.id);
    return {
      id: q.id,
      status: q.status === "failed" ? "failed" : "needs_review",
      merchantName: q.merchantName,
      purchaseDate: q.purchaseDate,
      totalCents: q.totalCents,
      subtotalCents: q.subtotalCents,
      taxCents: q.taxCents,
      category: q.categoryName ? { name: q.categoryName, icon: q.categoryIcon, color: q.categoryColor } : null,
      reasons: q.status === "failed" ? ["ai_failed"] : q.reviewReasons.length ? q.reviewReasons : ["low_confidence"],
      itemCount: sum?.n ?? 0,
      itemsCents: sum?.cents ?? 0,
      pages: files.filter((f) => f.receiptId === q.id).map(({ id, pageNo, width, height }) => ({ id, pageNo, width, height })),
    };
  });

  const stillReading = reading?.n ?? 0;
  return (
    <>
      {/* The stack keeps its own count, which updates as cards are filed. */}
      <PageHeader title="Review" />
      <PageBody className="space-y-4">
        {stillReading > 0 && (
          <div className="mx-auto flex max-w-lg items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-callout lg:max-w-4xl">
            <Loader2 size={18} className="shrink-0 animate-spin text-accent" aria-hidden />
            Claude is still reading {plural(stillReading, "receipt")}. Any that need a look will join the stack.
            <AutoRefresh />
          </div>
        )}
        <ReviewStack items={items} />
      </PageBody>
    </>
  );
}
