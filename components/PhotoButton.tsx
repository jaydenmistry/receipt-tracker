"use client";

import { Expand } from "lucide-react";

/** A small photo that opens full screen. `data-photo` is what the viewer grows out of, and shrinks back into. */
export function PhotoButton({ id, of, className = "", onOpen }: { id: string; /** "the receipt from Dec 14" */ of: string; className?: string; onOpen: () => void }) {
  return (
    <button type="button" aria-haspopup="dialog" aria-label={`Enlarge ${of}`} onClick={onOpen} className={`pressable relative shrink-0 cursor-zoom-in overflow-hidden bg-surface-2 ${className}`}>
      <img data-photo={id} src={`/api/files/${id}/thumb`} alt="" loading="lazy" draggable={false} className="absolute inset-0 size-full object-cover object-top" />
      <span aria-hidden className="absolute right-1 bottom-1 flex size-6 items-center justify-center rounded-full bg-black/55 text-white">
        <Expand size={13} />
      </span>
    </button>
  );
}
