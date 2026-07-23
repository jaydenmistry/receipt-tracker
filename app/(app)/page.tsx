import { PageBody, PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/lib/session";

export default async function HomePage() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title={`Hi, ${user.name.split(" ")[0]}`} subtitle="Here's where the household money went." />
      <PageBody>
        <div className="card p-6 text-ink-2">Dashboard coming up.</div>
      </PageBody>
    </>
  );
}
