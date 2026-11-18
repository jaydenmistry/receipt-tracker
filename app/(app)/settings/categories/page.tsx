import { and, asc, count, isNull } from "drizzle-orm";
import Link from "next/link";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { TAX_TYPES, taxLabel } from "@/lib/taxes";
import { AddCategory, CategoryRow } from "./CategoryControls";

export const metadata = { title: "Categories" };

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  await requireUser("admin");
  const showArchived = (await searchParams).archived === "1";
  const c = schema.categories;
  const r = schema.receipts;
  const [cats, counts] = await Promise.all([
    db.select().from(c).orderBy(asc(c.sortOrder), asc(c.name)),
    db.select({ id: r.categoryId, n: count() }).from(r).where(and(isNull(r.deletedAt))).groupBy(r.categoryId),
  ]);
  const countOf = new Map(counts.map((x) => [x.id, x.n]));
  const taxOptions = Object.entries(TAX_TYPES).map(([value, t]) => ({ value, label: t.label }));
  const archivedCount = cats.filter((x) => x.archived).length;
  const parents = cats.filter((x) => !x.parentId && (showArchived || !x.archived));

  return (
    <>
      <PageHeader title="Categories" subtitle="What receipts get filed under. Claude picks from these." back={{ href: "/settings", label: "Settings" }} />
      <PageBody narrow className="space-y-4">
        {parents.map((p) => {
          const children = cats.filter((x) => x.parentId === p.id && (showArchived || !x.archived));
          const total = (countOf.get(p.id) ?? 0) + children.reduce((s, ch) => s + (countOf.get(ch.id) ?? 0), 0);
          return (
            <section key={p.id} aria-label={p.name} className="card divide-y divide-line overflow-hidden">
              <CategoryRow cat={p} count={total} taxLabel={taxLabel(p.taxType)} taxOptions={taxOptions} />
              {children.map((ch) => (
                <CategoryRow key={ch.id} cat={ch} parentName={p.name} parentColor={p.color} count={countOf.get(ch.id) ?? 0} taxLabel={taxLabel(ch.taxType)} taxOptions={taxOptions} />
              ))}
              {!p.archived && <AddCategory parentId={p.id} parentName={p.name} parentColor={p.color} taxOptions={taxOptions} />}
            </section>
          );
        })}
        <AddCategory parentId={null} taxOptions={taxOptions} />
        {archivedCount > 0 && (
          <Link href={showArchived ? "/settings/categories" : "/settings/categories?archived=1"} className="hit inline-block px-4 text-callout text-accent">
            {showArchived ? "Hide archived" : `Show ${archivedCount} archived`}
          </Link>
        )}
      </PageBody>
    </>
  );
}
