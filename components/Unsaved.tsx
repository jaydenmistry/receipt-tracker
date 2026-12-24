"use client";

import { useState } from "react";

/**
 * For a sheet with work in it: closing it with something changed asks first.
 * `now` is everything that would be lost, as text. Changing more takes the
 * question away again.
 */
export function useUnsaved(now: string): { asking: boolean; onHold: (() => void) | undefined } {
  const [was] = useState(now);
  const [asked, setAsked] = useState<string | null>(null);
  return { asking: asked === now, onHold: now === was ? undefined : () => setAsked(now) };
}

/** The question, in place of the sheet's footer. `children` is the button that saves. */
export function UnsavedFooter({ onDiscard, children }: { onDiscard: () => void; children: React.ReactNode }) {
  return (
    <div className="space-y-2.5">
      <p role="alert" className="text-center text-callout font-medium">
        This isn’t saved yet
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-secondary h-12 text-body text-bad" onClick={onDiscard}>
          Discard
        </button>
        {children}
      </div>
    </div>
  );
}
