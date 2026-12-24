import { Loader2 } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { outlinesOf } from "@/lib/photo/outlines";
import { getSplit } from "@/lib/photo/splits";
import { requireUser } from "@/lib/session";
import { AutoRefresh } from "../../../receipts/[id]/AutoRefresh";
import { outlineMyself } from "../actions";
import { SplitEditor, Waiting } from "./SplitEditor";

export const metadata = { title: "Several receipts" };

export default async function SplitPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("member");
  const { id } = await params;
  const split = /^[0-9a-f-]{36}$/.test(id) ? await getSplit(user.id, id) : null;
  if (!split) notFound();
  if (split.status === "done") redirect(`/scan?added=${split.id}`);
  const photo = { url: `/api/splits/${split.id}`, width: split.width, height: split.height, longSide: split.longSide };
  const finding = split.status === "finding";

  return (
    <>
      <PageHeader title="Several receipts" subtitle={finding ? "Finding each one in your photo." : "Check that each receipt is outlined, then save them all."} back={{ href: "/scan", label: "Add" }} />
      <PageBody>
        {finding ? (
          <div className="mx-auto max-w-xl space-y-4">
            <AutoRefresh everyMs={1500} />
            <Waiting id={split.id} />
            <div className="relative mx-auto overflow-hidden rounded-2xl bg-surface-2" style={{ aspectRatio: photo.width / photo.height, width: `min(100%, ${52 * (photo.width / photo.height)}dvh)` }}>
              <img src={photo.url} alt="Your photo" className="size-full opacity-60" />
              <p role="status" className="absolute inset-x-3 bottom-3 mx-auto flex w-fit items-center gap-2 rounded-full bg-surface px-4 py-2 text-callout shadow-[var(--shadow-float)]">
                <Loader2 size={18} className="shrink-0 animate-spin text-accent" aria-hidden /> Looking for receipts…
              </p>
            </div>
            <p className="text-center text-callout text-ink-2">Usually about 10 seconds. You can leave: the photo stays on the Add page.</p>
            <form action={outlineMyself.bind(null, split.id)} className="flex justify-center">
              <button type="submit" className="btn-ghost h-auto min-h-11 py-2">
                Outline them myself
              </button>
            </form>
          </div>
        ) : (
          <SplitEditor key={split.problem} id={split.id} photo={photo} outlines={outlinesOf(split)} problem={split.problem} />
        )}
      </PageBody>
    </>
  );
}
