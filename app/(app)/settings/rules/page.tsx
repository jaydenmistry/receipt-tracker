import { desc, eq } from "drizzle-orm";
import { Store, Tag } from "lucide-react";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { formatDate, plural } from "@/lib/format";
import { categoryOptions } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { DeleteRule, RuleCategorySelect } from "./RuleControls";

export const metadata = { title: "Filing rules" };

export default async function RulesPage() {
  await requireUser("member");
  const r = schema.categoryRules;
  const [rules, options, merchants] = await Promise.all([
    db
      .select({ id: r.id, matchType: r.matchType, pattern: r.pattern, categoryId: r.categoryId, hits: r.hits, createdAt: r.createdAt, by: schema.user.name })
      .from(r)
      .leftJoin(schema.user, eq(schema.user.id, r.createdById))
      .orderBy(desc(r.hits), desc(r.createdAt)),
    categoryOptions(),
    db.select({ key: schema.merchants.key, name: schema.merchants.name }).from(schema.merchants),
  ]);
  const nameOf = new Map(merchants.map((m) => [m.key, m.name]));
  const choices = options.map((o) => ({ id: o.id, label: o.depth ? `  ${o.name}` : o.name }));

  return (
    <>
      <PageHeader title="Filing rules" subtitle="Learned when you correct a receipt and tick “always file this store here”." back={{ href: "/settings", label: "Settings" }} />
      <PageBody>
        <div className="max-w-2xl">
          {rules.length === 0 ? (
            <div className="card p-6 text-center text-callout text-ink-2">
              No rules yet. When you change a receipt&apos;s category, tick <span className="font-medium text-ink">Always file this store here</span> and new receipts follow it from then on.
            </div>
          ) : (
            <ul className="card divide-y divide-line px-4">
              {rules.map((rule) => {
                const subject = rule.matchType === "merchant" ? (nameOf.get(rule.pattern) ?? rule.pattern) : `Items containing “${rule.pattern}”`;
                // Missing from the options means its category was archived; keep it selectable so the select isn't blank.
                const opts = choices.some((c) => c.id === rule.categoryId) ? choices : [{ id: rule.categoryId, label: "(archived category)" }, ...choices];
                return (
                  <li key={rule.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2">{rule.matchType === "merchant" ? <Store size={17} /> : <Tag size={17} />}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-callout font-medium">{subject}</p>
                      <p className="truncate text-footnote text-ink-3">
                        {rule.hits ? `Used ${plural(rule.hits, "time")}` : "Not used yet"} · added {formatDate(rule.createdAt.toISOString().slice(0, 10))}
                        {rule.by && ` by ${rule.by.split(" ")[0]}`}
                      </p>
                    </div>
                    <div className="flex w-full items-center gap-2 pl-12 sm:w-auto sm:pl-0">
                      <div className="min-w-0 flex-1 sm:w-48">
                        <RuleCategorySelect id={rule.id} categoryId={rule.categoryId} options={opts} label={`Category for ${subject}`} />
                      </div>
                      <DeleteRule id={rule.id} label={`Delete rule for ${subject}`} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </PageBody>
    </>
  );
}
