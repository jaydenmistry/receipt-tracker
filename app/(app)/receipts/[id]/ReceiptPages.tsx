"use client";

import { Download, Expand, FileText, ZoomIn, ZoomOut } from "lucide-react";
import { useState } from "react";

interface Page {
  id: string;
  pageNo: number;
  width: number | null;
  height: number | null;
}

export function ReceiptPages({ pages, pdfId }: { pages: Page[]; pdfId: string | null }) {
  const [current, setCurrent] = useState(0);
  const [zoom, setZoom] = useState(false);
  const page = pages[current];

  if (!page) {
    return <div className="card flex h-24 items-center justify-center text-sm text-ink-3 lg:aspect-[3/4] lg:h-auto">No photo of this receipt</div>;
  }

  return (
    <div className="space-y-2">
      <div className={`card relative overflow-auto bg-surface-2 ${zoom ? "max-h-[80vh]" : ""}`}>
        <button
          type="button"
          onClick={() => setZoom((z) => !z)}
          className={`block w-full ${zoom ? "cursor-zoom-out" : "cursor-zoom-in"}`}
          aria-label={zoom ? "Zoom out" : "Zoom in"}
        >
          <img
            src={`/api/files/${page.id}/display`}
            alt={`Receipt page ${page.pageNo}`}
            width={page.width ?? undefined}
            height={page.height ?? undefined}
            className={zoom ? "h-auto w-[200%] max-w-none" : "mx-auto h-auto max-h-[70vh] w-auto max-w-full object-contain"}
          />
        </button>
      </div>

      <div className="flex items-center gap-2">
        {pages.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto">
            {pages.map((p, i) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setCurrent(i)}
                aria-label={`Page ${p.pageNo}`}
                aria-current={i === current}
                className={`size-12 shrink-0 overflow-hidden rounded-lg border-2 ${i === current ? "border-accent" : "border-transparent"}`}
              >
                <img src={`/api/files/${p.id}/thumb`} alt="" className="size-full object-cover object-top" />
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex gap-1">
          <button type="button" className="btn-ghost min-h-9 px-2.5" onClick={() => setZoom((z) => !z)} aria-label={zoom ? "Zoom out" : "Zoom in"}>
            {zoom ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
          </button>
          <a className="btn-ghost min-h-9 px-2.5" href={`/api/files/${page.id}/display`} target="_blank" rel="noopener" aria-label="Open full size">
            <Expand size={18} />
          </a>
          <a className="btn-ghost min-h-9 px-2.5" href={`/api/files/${pdfId ?? page.id}/original`} aria-label="Download original">
            {pdfId ? <FileText size={18} /> : <Download size={18} />}
          </a>
        </div>
      </div>
    </div>
  );
}
