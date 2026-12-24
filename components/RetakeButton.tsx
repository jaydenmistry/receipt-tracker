"use client";

import { Camera, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "@/components/Toaster";
import { useBusy } from "@/lib/client/busy";

/** Sends a photo somewhere. What went wrong comes back in words. */
export async function sendPhoto<T>(url: string, photo: File, fields: Record<string, string> = {}): Promise<{ ok: true; body: T } | { ok: false; error: string }> {
  const form = new FormData();
  form.set("photo", photo, photo.name);
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  try {
    const res = await fetch(url, { method: "POST", body: form });
    const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (res.ok && body) return { ok: true, body };
    return { ok: false, error: res.status === 401 ? "You’ve been signed out. Sign in again and retry." : (body?.error ?? "That photo couldn’t be sent. Try again.") };
  } catch {
    return { ok: false, error: "No connection. Try again when you’re online." };
  }
}

/** The phone's camera, for one picture. */
export function useCamera(onPhoto: (photo: File) => void): { open: () => void; input: React.ReactNode } {
  const ref = useRef<HTMLInputElement>(null);
  return {
    open: () => ref.current?.click(),
    input: (
      <input
        ref={ref}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(e) => {
          const photo = e.target.files?.[0];
          e.target.value = "";
          if (photo) onPhoto(photo);
        }}
      />
    ),
  };
}

/** Photographs a saved receipt again: the new photo takes the place of the old one, and it's read afresh. */
export function RetakeButton({ receiptId, page, label = "Retake", className, onSent }: { receiptId: string; /** Which page, when there are several. */ page?: string; label?: string; className: string; onSent: () => void }) {
  const [sending, setSending] = useState(false);
  useBusy(sending);
  const camera = useCamera(async (photo) => {
    setSending(true);
    const r = await sendPhoto(`/api/receipts/${receiptId}/photo`, photo, page ? { page } : {});
    setSending(false);
    if (!r.ok) return void toast({ message: r.error, tone: "error" });
    toast({ message: "Got it. Reading the new photo" });
    onSent();
  });
  return (
    <>
      {camera.input}
      <button type="button" className={className} disabled={sending} onClick={camera.open}>
        {sending ? <Loader2 size={17} className="animate-spin" aria-hidden /> : <Camera size={17} aria-hidden />} {sending ? "Sending…" : label}
      </button>
    </>
  );
}
