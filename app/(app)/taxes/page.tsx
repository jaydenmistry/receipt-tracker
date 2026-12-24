import { Download, Landmark } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/Badges";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { formatDate, money, plural } from "@/lib/format";
import { todayIso } from "@/lib/receipts/extract";
import { householdPeople } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";
import { TAX_TYPES, type TaxType } from "@/lib/taxes";
import { taxEntries, taxYears } from "@/lib/taxes-data";

export const metadata = { title: "Taxes" };

export default async function TaxesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const current = Number(todayIso().slice(0, 4));
  const years = await taxYears(user.id);
  if (!years.includes(current)) years.unshift(current);
  const asked = Number(typeof sp.year === "string" ? sp.year : NaN);
  const year = years.includes(asked) ? asked : current;

  const [entries, people] = await Promise.all([taxEntries(user.id, year), householdPeople()]);
  const person = new Map(people.map((p) => [p.id, p]));
  const groups = (Object.keys(TAX_TYPES) as TaxType[])
    .map((t) => ({ type: t, rows: entries.filter((e) => e.taxType === t) }))
    .filter((g) => g.rows.length > 0);
  const grand = entries.reduce((s, e) => s + e.cents, 0);

  return (
    <>
      <PageHeader
        title="Taxes"
        back={{ href: "/more", label: "More" }}
        subtitle="Purchases marked as potentially deductible, ready for your tax preparer."
        actions={
          entries.length > 0 && (
            <a href={`/api/exports/taxes?year=${year}`} className="btn-secondary">
              <Download size={17} /> CSV
            </a>
          )
        }
      />
      <PageBody className="space-y-4">
        <nav className="flex gap-1 overflow-x-auto" aria-label="Tax year">
          {years.map((y) => (
            <Link
              key={y}
              href={y === current ? "/taxes" : `/taxes?year=${y}`}
              aria-current={y === year}
              className={`pressable flex min-h-11 items-center rounded-lg px-3.5 text-callout font-medium ${y === year ? "bg-accent text-accent-ink" : "bg-surface-2 text-ink-2"}`}
            >
              {y}
            </Link>
          ))}
        </nav>

        {groups.length === 0 ? (
          <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
            <Landmark size={32} className="text-ink-3" />
            <p className="text-ink-2">Nothing marked deductible in {year} yet.</p>
            <p className="max-w-md text-callout text-ink-3">
              Claude marks pharmacy, doctor and donation receipts automatically. You can mark any receipt or single item from its page.
            </p>
          </div>
        ) : (
          <>
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {groups.map((g) => (
                <a key={g.type} href={`#${g.type}`} className="card block p-4 hover:bg-surface-2">
                  <p className="text-callout text-ink-2">{TAX_TYPES[g.type].label}</p>
                  <p className="mt-1 text-title">{money(g.rows.reduce((s, e) => s + e.cents, 0))}</p>
                  <p className="text-footnote text-ink-3">{plural(g.rows.length, "purchase")}</p>
                </a>
              ))}
            </section>
            <p className="text-callout text-ink-2">
              {money(grand)} across {plural(entries.length, "purchase")} in {year}.
            </p>

            {groups.map((g) => (
              <section key={g.type} id={g.type} className="card scroll-mt-6 overflow-hidden">
                <div className="border-b border-line px-4 py-3">
                  <h2 className="font-semibold">{TAX_TYPES[g.type].label}</h2>
                  <p className="text-footnote text-ink-2">{TAX_TYPES[g.type].hint}</p>
                </div>
                <ul className="divide-y divide-line">
                  {g.rows.map((e, i) => {
                    const p = e.ownerId ? person.get(e.ownerId) : null;
                    return (
                      <li key={`${e.receiptId}-${i}`}>
                        <Link href={`/receipts/${e.receiptId}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-callout">{e.merchant ?? "Unknown store"}</span>
                            <span className="block truncate text-footnote text-ink-2">
                              {formatDate(e.date)} · {e.what}
                            </span>
                          </span>
                          {p && <Avatar name={p.name} color={p.color} size={20} />}
                          <span className="tnum w-20 shrink-0 text-right font-medium">{money(e.cents)}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </>
        )}
        <p className="px-1 text-footnote text-ink-3">A record to help at tax time, not tax advice. Your preparer decides what actually qualifies.</p>
      </PageBody>
    </>
  );
}
