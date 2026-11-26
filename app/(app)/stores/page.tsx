import { Store } from "lucide-react";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { env } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { categoryLooks } from "@/lib/receipts/queries";
import { todayIso } from "@/lib/receipts/extract";
import { requireUser } from "@/lib/session";
import { listStores } from "@/lib/stores";
import { StoreList } from "./StoreList";

export const metadata = { title: "Stores" };

export default async function StoresPage() {
  const user = await requireUser();
  const year = todayIso(env.timezone).slice(0, 4);
  const [stores, looks] = await Promise.all([listStores(user.id, year), categoryLooks()]);
  return (
    <>
      <PageHeader title="Stores" subtitle={stores.length ? `By what you've spent in ${year}` : undefined} back={{ href: "/more", label: "More" }} />
      <PageBody narrow className="space-y-4">
        {stores.length === 0 ? (
          <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
            <Store size={32} className="text-ink-3" aria-hidden />
            <p className="text-ink-2">Stores show up here once you&apos;ve added a receipt.</p>
          </div>
        ) : (
          <StoreList stores={stores.map(({ categoryId, lastDate, ...s }) => ({ ...s, last: formatDate(lastDate).replace(`, ${year}`, ""), icon: looks.get(categoryId ?? "")?.icon ?? null, color: looks.get(categoryId ?? "")?.color ?? null }))} />
        )}
      </PageBody>
    </>
  );
}
