"use client";

import { FileText, Loader2 } from "lucide-react";
import { useTransition } from "react";
import { toast } from "@/components/Toaster";

/** A PDF: into the phone's share sheet, to pass on however they like, or saved on a computer. */
export function GetPdf({ href, file, label = "Get PDF", className, disabled = false, onStale }: { href: string; file: string; label?: string; className: string; disabled?: boolean; /** What it's made from has changed since the page was drawn. */ onStale?: () => void }) {
  const [busy, start] = useTransition();
  const save = () => {
    const a = document.createElement("a");
    a.href = href;
    a.download = file;
    a.click();
  };
  const get = () =>
    start(async () => {
      const res = await fetch(href).catch(() => null);
      if (res?.status === 409 && onStale) return onStale();
      if (!res?.ok) return void toast({ message: "Couldn’t make the PDF. Try again.", tone: "error" });
      const pdf = new File([await res.blob()], file, { type: "application/pdf" });
      if (!matchMedia("(pointer: coarse)").matches || !navigator.canShare?.({ files: [pdf] })) return save();
      try {
        await navigator.share({ files: [pdf] });
      } catch (e) {
        // Closing the share sheet isn't a problem.
        if (e instanceof DOMException && e.name === "AbortError") return;
        // It took so long that the phone no longer counts it as a tap: one more.
        toast({ message: "The PDF is ready", action: { label: "Share", run: () => void navigator.share({ files: [pdf] }).catch(() => {}) } });
      }
    });
  return (
    <button type="button" className={className} disabled={disabled || busy} onClick={get}>
      {busy ? <Loader2 size={17} className="animate-spin" aria-hidden /> : <FileText size={17} aria-hidden />} {label}
    </button>
  );
}
