"use client";

import { ImagePlus, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { PhotoButton } from "@/components/PhotoButton";
import { PhotoViewer } from "@/components/PhotoViewer";
import { sendPhoto } from "@/components/RetakeButton";
import { toast } from "@/components/Toaster";
import { useBusy } from "@/lib/client/busy";
import type { ReturnPhoto } from "@/lib/send-backs";

/** The slip and the proof: each opens full screen. */
export function ReturnPhotos({ id, slip, proof, went, editable }: { id: string; slip: ReturnPhoto[]; proof: ReturnPhoto[]; /** It was handed over, so what's still to come is proof of that. */ went: boolean; editable: boolean }) {
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [viewer, setViewer] = useState<{ index: number; open: boolean }>({ index: 0, open: false });
  const [sending, setSending] = useState(false);
  useBusy(sending);
  const named = (list: ReturnPhoto[], name: string) => list.map((p, i) => ({ ...p, label: list.length > 1 ? `${name}, ${i + 1}` : name }));
  const pages = [...named(slip, "Slip"), ...named(proof, "Drop-off receipt")];
  const current = pages[viewer.index];
  const add = went ? "Add proof" : slip.length ? "Add a photo" : "Add the slip";

  return (
    <section aria-labelledby="g-photos">
      <h2 id="g-photos" className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">
        Photos
      </h2>
      <ul className="card flex flex-wrap gap-4 p-4">
        {pages.map((p, i) => (
          <li key={p.id} className="w-24">
            <PhotoButton id={p.id} of={`the ${p.label.toLowerCase()}`} className="h-32 w-24 rounded-xl border border-line" onOpen={() => setViewer({ index: i, open: true })} />
            <p className="mt-1.5 text-center text-footnote text-ink-2">{p.label}</p>
          </li>
        ))}
        {editable && (
          <li className="w-24">
            {/* No camera of its own: the phone offers that next to its photos, and an emailed proof is a screenshot. */}
            <input
              ref={file}
              type="file"
              accept="image/*,application/pdf,.heic,.heif"
              className="hidden"
              aria-hidden
              tabIndex={-1}
              onChange={async (e) => {
                const photo = e.target.files?.[0];
                e.target.value = "";
                if (!photo) return;
                setSending(true);
                const r = await sendPhoto(`/api/returns/${id}/photo`, photo, { kind: went ? "drop_off" : "slip" });
                setSending(false);
                if (!r.ok) return void toast({ message: r.error, tone: "error" });
                router.refresh();
              }}
            />
            <button type="button" disabled={sending} onClick={() => file.current?.click()} className="pressable flex h-32 w-24 flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-line text-accent hover:border-accent">
              {sending ? <Loader2 size={22} className="animate-spin" aria-hidden /> : <ImagePlus size={22} aria-hidden />}
              <span className="px-1 text-center text-footnote font-medium">{sending ? "Sending…" : add}</span>
            </button>
          </li>
        )}
      </ul>
      {current && (
        <PhotoViewer
          pages={pages}
          index={viewer.index}
          onIndex={(index) => setViewer({ index, open: true })}
          open={viewer.open}
          onClose={() => setViewer((v) => ({ ...v, open: false }))}
          source={() => document.querySelector<HTMLElement>(`[data-photo="${current.id}"]`)}
          downloadHref={`/api/files/${current.id}/original`}
        />
      )}
    </section>
  );
}
