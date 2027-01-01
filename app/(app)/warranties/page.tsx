import { PageBody, PageHeader } from "@/components/PageHeader";
import { plural } from "@/lib/format";
import { todayIso } from "@/lib/receipts/extract";
import { requireUser } from "@/lib/session";
import { trackedItems } from "./tracked";
import { PastItem, TrackedItem } from "./TrackedItem";

export const metadata = { title: "Warranties" };

export default async function WarrantiesPage() {
  const user = await requireUser();
  const today = todayIso();
  const { covered, pastWarranties: past } = await trackedItems(user.id, today);
  const editable = user.role !== "viewer";

  return (
    <>
      <PageHeader title="Warranties" subtitle="With a reminder before each one runs out." back={{ href: "/more", label: "More" }} />
      <PageBody className="space-y-4">
        <section className="card px-4 pt-3 pb-1">
          <h2 className="font-semibold">Under warranty {covered.length > 0 && <span className="font-normal text-ink-3">· {covered.length}</span>}</h2>
          {covered.length === 0 ? (
            <p className="py-3 text-callout text-ink-3">Electronics, appliances and tools get a warranty date by themselves when the receipt is read.</p>
          ) : (
            <ul className="divide-y divide-line">
              {covered.map((r) => (
                <TrackedItem key={r.id} r={r} kind="warranty" today={today} editable={editable} />
              ))}
            </ul>
          )}
        </section>

        {past.length > 0 && (
          <details className="card px-4 py-3">
            <summary className="cursor-pointer font-semibold">Past and done · {plural(past.length, "item")}</summary>
            <ul className="mt-2 divide-y divide-line">
              {past.map((r) => (
                <PastItem key={r.id} r={r} editable={editable} />
              ))}
            </ul>
          </details>
        )}
      </PageBody>
    </>
  );
}
