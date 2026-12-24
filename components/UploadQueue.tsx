"use client";

import { CloudOff, CloudUpload, Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushUploads, listUploads, QUEUE_EVENT, type FlushResult } from "@/lib/client/upload-queue";
import { plural } from "@/lib/format";

/**
 * Shows receipts waiting on this phone and uploads them when online: on
 * open, when the connection returns, and whenever something is queued.
 */
export function UploadQueue({ userId, onSent }: { userId: string; /** `gone` from the queue, and the receipts they became. */ onSent: (gone: string[], receiptIds: string[]) => void }) {
  const router = useRouter();
  const [waiting, setWaiting] = useState(0);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<FlushResult | null>(null);
  const running = useRef(false);

  const refreshCount = useCallback(async () => {
    try {
      setWaiting((await listUploads(userId)).length);
    } catch {
      setWaiting(0);
    }
  }, [userId]);

  const flush = useCallback(async () => {
    if (running.current || !navigator.onLine) return;
    if ((await listUploads(userId).catch(() => [])).length === 0) return;
    running.current = true;
    setBusy(true);
    try {
      const r = await flushUploads(userId);
      setLast(r);
      if (r.gone.length > 0) onSent(r.gone, r.receiptIds);
      if (r.uploaded > 0) router.refresh();
    } finally {
      running.current = false;
      setBusy(false);
      await refreshCount();
    }
  }, [userId, router, refreshCount, onSent]);

  useEffect(() => {
    if (!("indexedDB" in window)) return;
    const onChange = () => void refreshCount().then(flush);
    onChange();
    window.addEventListener("online", flush);
    window.addEventListener(QUEUE_EVENT, onChange);
    return () => {
      window.removeEventListener("online", flush);
      window.removeEventListener(QUEUE_EVENT, onChange);
    };
  }, [flush, refreshCount]);

  // Good news doesn't need to be sent away; what was refused does.
  useEffect(() => {
    if (!last || last.rejected.length > 0 || last.remaining > 0) return;
    const t = setTimeout(() => setLast(null), 6000);
    return () => clearTimeout(t);
  }, [last]);

  const done = last && (last.uploaded > 0 || last.rejected.length > 0) && !busy && waiting === 0;
  if (!busy && waiting === 0 && !done) return null;

  return (
    <div role="status" className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-30 mx-auto max-w-md lg:bottom-6 lg:left-auto lg:right-6 lg:mx-0">
      <div className="card flex items-start gap-3 p-3 text-callout shadow-lg">
        {busy ? (
          <Loader2 size={18} className="mt-0.5 shrink-0 animate-spin text-accent" />
        ) : waiting > 0 ? (
          <CloudOff size={18} className="mt-0.5 shrink-0 text-warn" />
        ) : (
          <CloudUpload size={18} className="mt-0.5 shrink-0 text-accent" />
        )}
        <div className="min-w-0 flex-1">
          {busy ? (
            <p>Uploading {plural(waiting, "receipt")} you scanned offline…</p>
          ) : waiting > 0 ? (
            <p>
              {plural(waiting, "receipt")} saved on this phone. {last?.stoppedBy === "signed-out" ? "Sign in again to upload." : "Uploads when you're back online."}
            </p>
          ) : (
            <>
              {last!.uploaded > 0 && <p>Uploaded {plural(last!.uploaded, "receipt")} you scanned offline.</p>}
              {last!.rejected.map((r) => (
                <p key={r.names} className="text-bad">
                  {r.names}: {r.error}
                </p>
              ))}
            </>
          )}
        </div>
        {done && (
          <button type="button" className="btn-ghost hit -m-1 size-8 min-h-8 p-0" aria-label="Dismiss" onClick={() => setLast(null)}>
            <X size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
