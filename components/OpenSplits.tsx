import { ChevronRight, Images } from "lucide-react";
import Link from "next/link";
import { Group } from "@/components/Grouped";
import { plural } from "@/lib/format";

/** Photos of several receipts that were left before they were filed. */
export function OpenSplits({ splits }: { splits: { id: string; finding: boolean; receipts: number }[] }) {
  if (splits.length === 0) return null;
  return (
    <Group title="Photos to finish" id="g-splits">
      {splits.map((s) => (
        <Link key={s.id} href={`/scan/split/${s.id}`} data-nav="forward" className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
          <Images size={20} className="shrink-0 text-accent" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-body">{s.finding ? "Looking for receipts…" : s.receipts ? `${plural(s.receipts, "receipt")} in one photo` : "Photo of several receipts"}</span>
            <span className="block text-footnote text-ink-2">Not saved yet: check the outlines</span>
          </span>
          <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
        </Link>
      ))}
    </Group>
  );
}
