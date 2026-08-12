import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { CheckCircle2, Loader2 } from "lucide-react";
import Link from "next/link";
import { CategoryIcon } from "@/components/CategoryIcon";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { formatDate, money, plural } from "@/lib/format";
import { visibleTo } from "@/lib/receipts/access";
import { reasonLabel } from "@/lib/review";
import { requireUser } from "@/lib/session";
import { QuickApprove } from "./QuickApprove";

export const metadata = { title: "Review" };

export default async function ReviewPage() {
  const user = await requireUser("member");
  const r = schema.receipts;
  const c = schema.categories;
  // A fresh builder per query: Drizzle builders mutate in place on .where().
  const base = () =>
    db
      .select({
        id: r.id,
        status: r.status,
        merchantName: r.merchantName,
        purchaseDate: r.purchaseDate,
        totalCents: r.totalCents,
        reviewReasons: r.reviewReasons,
        lastError: r.lastError,
        createdAt: r.createdAt,
        categoryName: c.name,
        categoryIcon: c.icon,
        categoryColor: c.color,
      })
      .from(r)
      .leftJoin(c, eq(c.id, r.categoryId));
  const [queue, reading] = await Promise.all([
    base()
      .where(
        and(visibleTo(user.id), inArray(r.status, ["needs_review", "failed"])),
      )
      .orderBy(asc(r.createdAt))
      .limit(200),
    base()
      .where(and(visibleTo(user.id), eq(r.status, "processing")))
      .orderBy(desc(r.createdAt))
      .limit(50),
  ]);
  const files = queue.length
    ? await db
        .select({
          id: schema.receiptFiles.id,
          receiptId: schema.receiptFiles.receiptId,
        })
        .from(schema.receiptFiles)
        .where(
          and(
            inArray(
              schema.receiptFiles.receiptId,
              queue.map((q) => q.id),
            ),
            eq(schema.receiptFiles.kind, "page"),
            eq(schema.receiptFiles.pageNo, 1),
          ),
        )
    : [];
  const thumb = new Map(files.map((f) => [f.receiptId, f.id]));

  return (
    <>
      <PageHeader
        title="Review"
        subtitle={
          queue.length
            ? `${plural(queue.length, "receipt")} ${queue.length === 1 ? "needs" : "need"} a quick look`
            : undefined
        }
      />
      <PageBody className="space-y-4 pb-28">
        {reading.length > 0 && (
          <div className="flex items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-sm">
            <Loader2 size={18} className="animate-spin text-accent" />
            Claude is still reading {plural(reading.length, "receipt")}.
          </div>
        )}

        {queue.length === 0 ? (
          <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
            <CheckCircle2 size={36} className="text-good" />
            <p className="font-medium">All caught up</p>
            <p className="text-sm text-ink-2">
              Receipts Claude isn&apos;t sure about will show up here.
            </p>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {queue.map((q) => {
              const t = thumb.get(q.id);
              return (
                <li key={q.id} className="card flex gap-3 p-3">
                  <Link href={`/receipts/${q.id}`} className="shrink-0">
                    {t ? (
                      <img
                        src={`/api/files/${t}/thumb`}
                        alt=""
                        loading="lazy"
                        className="h-28 w-20 rounded-lg border border-line bg-surface-2 object-cover object-top"
                      />
                    ) : (
                      <span className="block h-28 w-20 rounded-lg bg-surface-2" />
                    )}
                  </Link>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <Link href={`/receipts/${q.id}`} className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-medium">
                          {q.merchantName ?? "Unknown store"}
                        </span>
                        <span className="tnum shrink-0 font-semibold">
                          {money(q.totalCents)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-ink-2">
                        {q.categoryName && (
                          <CategoryIcon
                            icon={q.categoryIcon}
                            color={q.categoryColor}
                            size="sm"
                          />
                        )}
                        <span className="truncate">
                          {q.categoryName ?? "No category"}
                        </span>
                        <span>· {formatDate(q.purchaseDate)}</span>
                      </div>
                    </Link>
                    <ul className="mt-2 flex flex-wrap gap-1">
                      {(q.status === "failed"
                        ? ["ai_failed"]
                        : q.reviewReasons
                      ).map((reason) => (
                        <li
                          key={reason}
                          className="chip bg-warn-soft text-warn"
                        >
                          {reasonLabel(reason)}
                        </li>
                      ))}
                    </ul>
                    <div className="mt-auto flex gap-2 pt-2">
                      <Link
                        href={`/receipts/${q.id}`}
                        className="btn-secondary min-h-9 flex-1 px-3 text-sm"
                      >
                        Open
                      </Link>
                      {q.totalCents !== null && q.purchaseDate && (
                        <QuickApprove id={q.id} />
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </PageBody>
    </>
  );
}
