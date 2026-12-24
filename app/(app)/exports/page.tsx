import { and, count, countDistinct, eq, gte, inArray, lte, sum } from "drizzle-orm";
import { Archive, Download, FileSpreadsheet, FileText, Landmark, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { plural } from "@/lib/format";
import { visibleTo } from "@/lib/receipts/access";
import { todayIso } from "@/lib/receipts/extract";
import { requireUser } from "@/lib/session";
import { taxYears } from "@/lib/taxes-data";

export const metadata = { title: "Exports" };

function size(bytes: number): string {
  if (bytes < 1024 * 1024) return "under 1 MB";
  if (bytes < 1024 ** 3) return `about ${Math.max(1, Math.round(bytes / 1024 / 1024))} MB`;
  return `about ${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

async function yearInfo(userId: string, year: number) {
  const r = schema.receipts;
  const where = and(visibleTo(userId), inArray(r.status, ["filed", "needs_review"]), gte(r.purchaseDate, `${year}-01-01`), lte(r.purchaseDate, `${year}-12-31`));
  const [[receipts], [files]] = await Promise.all([
    db.select({ n: count() }).from(r).where(where),
    db
      .select({ bytes: sum(schema.receiptFiles.bytes), n: countDistinct(schema.receiptFiles.id) })
      .from(schema.receiptFiles)
      .innerJoin(r, eq(r.id, schema.receiptFiles.receiptId))
      .where(where),
  ]);
  return { receipts: receipts?.n ?? 0, files: files?.n ?? 0, bytes: Number(files?.bytes ?? 0) };
}

function Item({ icon: Icon, title, body, links }: { icon: LucideIcon; title: string; body: string; links: { href: string; label: string }[] }) {
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 p-4">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
        <Icon size={19} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-callout font-semibold">{title}</h2>
        <p className="text-callout text-ink-2">{body}</p>
      </div>
      <div className="flex w-full flex-wrap gap-2 pl-13 sm:w-auto sm:pl-0">
        {links.map((l) => (
          <a key={l.href} href={l.href} download className="btn-secondary min-h-10 text-callout">
            <Download size={15} aria-hidden /> {l.label}
          </a>
        ))}
      </div>
    </li>
  );
}

export default async function ExportsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await requireUser();
  const years = await taxYears(user.id);
  const thisYear = Number(todayIso(env.timezone).slice(0, 4));
  const asked = Number((await searchParams).year);
  const year = years.includes(asked) ? asked : (years.find((y) => y <= thisYear) ?? years[0]);

  if (!year) {
    return (
      <>
        <PageHeader title="Exports" subtitle="Your receipts as a spreadsheet, PDFs or one big zip." back={{ href: "/more", label: "More" }} />
        <PageBody>
          <div className="card max-w-2xl p-6 text-callout text-ink-2">Nothing to export yet. Once a few receipts are filed, they can be downloaded here.</div>
        </PageBody>
      </>
    );
  }

  const info = await yearInfo(user.id, year);
  const q = `year=${year}`;

  return (
    <>
      <PageHeader title="Exports" subtitle="Your receipts as a spreadsheet, PDFs or one big zip." back={{ href: "/more", label: "More" }} />
      <PageBody>
        <div className="max-w-2xl space-y-3">
          {years.length > 1 && (
            <nav aria-label="Year" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {years.map((y) => (
                <Link
                  key={y}
                  href={`/exports?year=${y}`}
                  aria-current={y === year ? "page" : undefined}
                  className="shrink-0 rounded-full border border-line px-3 py-1.5 text-callout text-ink-2 aria-[current=page]:border-accent aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent"
                >
                  {y}
                </Link>
              ))}
            </nav>
          )}
          <p className="px-1 text-callout text-ink-2">
            {year}: {plural(info.receipts, "receipt")}
            {year === thisYear ? " so far" : ""}. Exports include household receipts and your own private ones.
          </p>
          <ul className="card divide-y divide-line">
            <Item
              icon={FileSpreadsheet}
              title="Spreadsheet"
              body="Every receipt and item, plus spending by month and category. Opens in Excel, Numbers and Google Sheets."
              links={[
                { href: `/api/exports/workbook?${q}`, label: `${year}` },
                ...(years.length > 1 ? [{ href: "/api/exports/workbook?year=all", label: "All years" }] : []),
              ]}
            />
            <Item icon={FileText} title="Summary" body="A short PDF: totals by month and category, the stores you spent most at, and what's marked deductible." links={[{ href: `/api/exports/summary?${q}`, label: `${year} PDF` }]} />
            <Item
              icon={Landmark}
              title="Tax packet"
              body="Everything marked tax-relevant, totaled by type, with a photo of each receipt. For whoever does your taxes."
              links={[{ href: `/api/exports/tax-packet?${q}`, label: `${year} PDF` }]}
            />
            <Item
              icon={Archive}
              title="Year-end archive"
              body={`The spreadsheet, both PDFs and ${info.files === 1 ? `the original photo (${size(info.bytes)})` : info.files ? `all ${info.files} original photos (${size(info.bytes)})` : "the original photos"}, filed by month. Worth keeping somewhere safe.`}
              links={[{ href: `/api/exports/archive?${q}`, label: `${year} zip` }]}
            />
          </ul>
        </div>
      </PageBody>
    </>
  );
}
