"use client";

import { Camera, Expand } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, ViewTransition } from "react";
import { PaperPhoto, type PhotoFocus } from "@/components/PaperPhoto";
import { PhotoViewer, type ViewerPage } from "@/components/PhotoViewer";
import { RetakeButton } from "@/components/RetakeButton";
import { Sheet } from "@/components/Sheet";

const RETAKE = "pressable absolute top-3 right-3 z-[1] flex min-h-10 items-center gap-1.5 rounded-full bg-black/55 px-3.5 text-callout font-medium text-white backdrop-blur-md";

/**
 * The receipt's photo on its page: tap for the full-screen viewer. The first
 * page shares a view-transition name with the thumbnail in the receipts
 * list, so opening a receipt grows the thumbnail into this photo.
 */
export function ReceiptPhoto({ receiptId, pages, pdfId, canRetake, checked, editing }: { receiptId: string; pages: ViewerPage[]; pdfId: string | null; canRetake: boolean; checked: boolean; /** On a phone the photo makes room for the fields, large enough to copy from. */ editing: boolean }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [current, setCurrent] = useState(0);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<PhotoFocus | null>(null);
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
    <div className="relative space-y-2">
      {editing && (
        <div className="card p-2 lg:hidden">
          <PaperPhoto
            key={page.id}
            page={page}
            alt={`Receipt page ${page.pageNo}`}
            start="top"
            look={null}
            onOpen={(at) => {
              setFocus(at);
              setOpen(true);
            }}
            className="h-[24dvh]"
          />
        </div>
      )}
      <button
        type="button"
        onClick={() => {
          setFocus(null);
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-label={pages.length > 1 ? `View page ${page.pageNo} full screen` : "View the photo full screen"}
        className={`card group relative w-full cursor-zoom-in overflow-hidden bg-surface-2 p-2 transition-[scale] duration-150 ease-(--ease-out-quick) active:scale-[0.99] ${editing ? "hidden lg:block" : "block"}`}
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

      {canRetake && !checked && <RetakeButton receiptId={receiptId} page={page.id} className={RETAKE} onSent={() => router.refresh()} />}
      {canRetake && checked && (
        <button type="button" className={RETAKE} aria-haspopup="dialog" onClick={() => setAsking(true)}>
          <Camera size={17} aria-hidden /> Retake
        </button>
      )}
      {canRetake && checked && (
        <Sheet
          open={asking}
          onClose={() => setAsking(false)}
          title="Take a new photo?"
          description="We read the new photo and replace what’s here, including what people changed."
          footer={
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn-secondary h-auto min-h-12 py-2" onClick={() => setAsking(false)}>
                Cancel
              </button>
              <RetakeButton
                receiptId={receiptId}
                page={page.id}
                label="Take photo"
                className="btn-primary h-auto min-h-12 py-2"
                onSent={() => {
                  setAsking(false);
                  router.refresh();
                }}
              />
            </div>
          }
        >
          {null}
        </Sheet>
      )}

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
        source={() => (img.current?.offsetParent ? img.current : null)}
        focus={focus}
        downloadHref={`/api/files/${pdfId ?? page.id}/original`}
      />
    </div>
  );
}
