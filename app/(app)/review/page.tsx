import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { Loader2 } from "lucide-react";
import { OpenSplits } from "@/components/OpenSplits";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { plural } from "@/lib/format";
import { env } from "@/lib/env";
import { openSplits } from "@/lib/photo/splits";
import { visibleTo } from "@/lib/receipts/access";
import { todayIso } from "@/lib/receipts/extract";
import { categoryOptions } from "@/lib/receipts/queries";
import { ASKS, purchaseOffers } from "@/lib/returns";
import { requireUser } from "@/lib/session";
import { AutoRefresh } from "../receipts/[id]/AutoRefresh";
import { ReviewStack, type ReviewItem } from "./ReviewStack";

export const metadata = { title: "To check" };

/** Categories offered first when the question is "What was this for?" */
const LIKELY = 4;

export default async function ReviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser("member");
  const { id } = await searchParams;
  const first = typeof id === "string" && /^[0-9a-f-]{36}$/.test(id) ? id : null;
  const r = schema.receipts;
  const c = schema.categories;
  const [queue, [reading], categories, splits] = await Promise.all([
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
        merchantId: r.merchantId,
        categoryId: r.categoryId,
        duplicateOfId: r.duplicateOfId,
        extractedAt: r.extractedAt,
        categoryName: c.name,
        categoryIcon: c.icon,
        categoryColor: c.color,
      })
      .from(r)
      .leftJoin(c, eq(c.id, r.categoryId))
      .where(and(visibleTo(user.id), inArray(r.status, ["needs_review", "failed"])))
      // The one that was asked for is always in the list.
      .orderBy(...(first ? [sql`${r.id} = ${first} desc`] : []), asc(r.createdAt))
      .limit(200),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(r)
      .where(and(visibleTo(user.id), eq(r.status, "processing"))),
    categoryOptions(),
    openSplits(user.id),
  ]);

  const ids = queue.map((q) => q.id);
  const [files, sums] = ids.length
    ? await Promise.all([
        db
          .select({ id: schema.receiptFiles.id, receiptId: schema.receiptFiles.receiptId, pageNo: schema.receiptFiles.pageNo, width: schema.receiptFiles.width, height: schema.receiptFiles.height, photo: sql<boolean>`${schema.receiptFiles.displayKey} is distinct from ${schema.receiptFiles.originalKey}` })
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

  // Only for the questions that need them: what this might be a copy of, and where receipts like it usually go.
  const others = queue.flatMap((q) => (q.duplicateOfId && q.reviewReasons.includes("possible_duplicate") ? [q.duplicateOfId] : []));
  const unfiled = queue.filter((q) => !q.categoryId);
  const [copies, used, offers] = await Promise.all([
    others.length
      ? db
          .select({ id: r.id, merchantName: r.merchantName, purchaseDate: r.purchaseDate, totalCents: r.totalCents, pages: sql<ReviewItem["pages"]>`(select coalesce(json_agg(json_build_object('id', f.id, 'pageNo', f.page_no, 'width', f.width, 'height', f.height) order by f.page_no), '[]') from receipt_files f where f.receipt_id = "receipts"."id" and f.kind = 'page')` })
          .from(r)
          .where(and(visibleTo(user.id), inArray(r.id, others)))
      : [],
    unfiled.length
      ? db
          .select({ merchantId: r.merchantId, categoryId: r.categoryId, n: sql<number>`count(*)::int` })
          .from(r)
          .where(and(visibleTo(user.id), isNotNull(r.categoryId), sql`${r.createdAt} > now() - interval '1 year'`))
          .groupBy(r.merchantId, r.categoryId)
      : [],
    purchaseOffers(user.id, queue.flatMap((q) => (q.reviewReasons.includes(ASKS) ? [q.id] : []))),
  ]);
  const choice = new Map(categories.map((x) => [x.id, { id: x.id, name: x.name, icon: x.icon, color: x.color }]));
  const likelyFor = (merchantId: string | null) => {
    const score = new Map<string, number>();
    // The same store outweighs everything else.
    for (const u of used) score.set(u.categoryId!, (score.get(u.categoryId!) ?? 0) + u.n * (merchantId && u.merchantId === merchantId ? 10_000 : 1));
    const ranked = [...score].sort((a, b) => b[1] - a[1]).flatMap(([cid]) => choice.get(cid) ?? []);
    return [...ranked, ...[...choice.values()].filter((x) => !score.has(x.id))].slice(0, LIKELY);
  };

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
      categoryId: q.categoryId,
      other: copies.find((x) => x.id === q.duplicateOfId) ?? null,
      likely: q.categoryId ? [] : likelyFor(q.merchantId),
      purchases: offers.get(q.id) ?? [],
      readAt: q.extractedAt?.toISOString() ?? null,
      pages: files.filter((f) => f.receiptId === q.id).map(({ id, pageNo, width, height }) => ({ id, pageNo, width, height })),
      canRetake: files.filter((f) => f.receiptId === q.id && f.photo).length === 1 && files.filter((f) => f.receiptId === q.id).length === 1,
    };
  });

  const today = todayIso(env.timezone);
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
  const stillReading = reading?.n ?? 0;
  return (
    <>
      {/* The stack keeps its own count, which updates as cards are filed. */}
      <PageHeader title="To check" back={{ href: "/receipts", label: "Receipts" }} />
      <PageBody className="space-y-4">
        {stillReading > 0 && (
          <div className="mx-auto flex max-w-lg items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-callout lg:max-w-4xl">
            <Loader2 size={18} className="shrink-0 animate-spin text-accent" aria-hidden />
            Claude is still reading {plural(stillReading, "receipt")}. Any that need a look will join the stack.
            <AutoRefresh />
          </div>
        )}
        {splits.length > 0 && (
          <div className="mx-auto max-w-lg lg:max-w-4xl">
            <OpenSplits splits={splits} />
          </div>
        )}
        <ReviewStack key={first} items={items} first={first} today={today} yesterday={yesterday} categories={[...choice.values()]} />
      </PageBody>
    </>
  );
}
