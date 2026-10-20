"use client";

import { Expand } from "lucide-react";
import { useRef, useState, ViewTransition } from "react";
import { PhotoViewer, type ViewerPage } from "@/components/PhotoViewer";

/**
 * The receipt's photo on its page: tap for the full-screen viewer. The first
 * page shares a view-transition name with the thumbnail in the receipts
 * list, so opening a receipt grows the thumbnail into this photo.
 */
export function ReceiptPhoto({ receiptId, pages, pdfId }: { receiptId: string; pages: ViewerPage[]; pdfId: string | null }) {
  const [current, setCurrent] = useState(0);
  const [open, setOpen] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  const page = pages[current];

  if (!page) {
    return <div className="card flex h-24 items-center justify-center text-callout text-ink-3 lg:aspect-[3/4] lg:h-auto">No photo of this receipt</div>;
  }

  const photo = (
    <img
      ref={img}
      src={`/api/files/${page.id}/display`}
      alt={`Receipt page ${page.pageNo}`}
      width={page.width ?? undefined}
      height={page.height ?? undefined}
      draggable={false}
      className="mx-auto h-auto max-h-[min(52vh,30rem)] w-auto max-w-full object-contain lg:max-h-[calc(100dvh-11rem)]"
    />
  );

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={pages.length > 1 ? `View page ${page.pageNo} full screen` : "View the photo full screen"}
        className="card group relative block w-full cursor-zoom-in overflow-hidden bg-surface-2 p-2 transition-[scale] duration-150 ease-(--ease-out-quick) active:scale-[0.99]"
      >
        {current === 0 ? (
          <ViewTransition name={`receipt-photo-${receiptId}`} share="morph" default="none">
            {photo}
          </ViewTransition>
        ) : (
          photo
        )}
        <span className="absolute right-3 bottom-3 flex size-9 items-center justify-center rounded-full bg-black/45 text-white opacity-80 backdrop-blur-md transition-opacity group-hover:opacity-100">
          <Expand size={17} aria-hidden />
        </span>
      </button>

      {pages.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto" role="group" aria-label="Pages">
          {pages.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setCurrent(i)}
              aria-label={`Page ${p.pageNo}`}
              aria-pressed={i === current}
              className={`pressable size-12 shrink-0 overflow-hidden rounded-lg border-2 ${i === current ? "border-accent" : "border-transparent"}`}
            >
              <img src={`/api/files/${p.id}/thumb`} alt="" className="size-full object-cover object-top" />
            </button>
          ))}
        </div>
      )}

      <PhotoViewer
        pages={pages}
        index={current}
        onIndex={setCurrent}
        open={open}
        onClose={() => setOpen(false)}
        source={() => img.current}
        downloadHref={`/api/files/${pdfId ?? page.id}/original`}
      />
    </div>
  );
}
