"use client";

import { Camera, Check, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { useCamera } from "@/components/RetakeButton";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";
import { useBusy } from "@/lib/client/busy";
import { buzz } from "@/lib/client/haptics";
import { queueUpload } from "@/lib/client/upload-queue";
import { formatDate, plural } from "@/lib/format";
import { markDropped, undoDropped } from "./actions";

export interface ToDrop {
  id: string;
  title: string;
  detail: string;
  thumbId: string | null;
}

/**
 * At the counter: these were handed over, and here's what they gave for it.
 * The photo goes the way receipts do, so without a signal it waits on the
 * phone: it's the only proof there is.
 */
export function DropOffSheet({ open, onClose, items, chosen, userId, today, yesterday }: { open: boolean; onClose: () => void; items: ToDrop[]; /** Ticked from the start. */ chosen: string[]; userId: string; today: string; yesterday: string }) {
  const id = useId();
  const router = useRouter();
  const [picked, setPicked] = useState(() => new Set(chosen));
  const [on, setOn] = useState(today);
  const [other, setOther] = useState(false);
  const [busy, setBusy] = useState<"photo" | "none" | null>(null);
  const [error, setError] = useState<string | null>(null);
  useBusy(busy !== null);
  const file = useRef<HTMLInputElement>(null);
  const ids = items.filter((x) => picked.has(x.id)).map((x) => x.id);
  const many = ids.length > 1;

  const done = (note?: string) => {
    buzz("done");
    onClose();
    toast({ message: note ?? `${many ? `${plural(ids.length, "return")} dropped off` : "Dropped off"}. We’ll say so if the refund is late.`, action: { label: "Undo", run: () => void undoDropped(ids).then((r) => !r.ok && toast({ message: r.error, tone: "error" })) } });
  };
  const wrong = (message: string) => {
    buzz("wrong");
    setBusy(null);
    setError(message);
  };

  async function send(photo: File) {
    if (ids.length === 0) return;
    setError(null);
    setBusy("photo");
    const fields = { dropOffFor: ids.join(","), droppedOn: on };
    const form = new FormData();
    form.append("files", photo, photo.name);
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    const res = await fetch("/api/receipts", { method: "POST", body: form }).catch(() => null);
    if (!res) {
      try {
        await queueUpload({ userId, files: [photo], fields });
      } catch {
        return wrong("No connection, and this phone couldn’t keep the photo. Try again when you’re online.");
      }
      buzz("done");
      onClose();
      return void toast({ message: "No connection. The photo is kept on this phone, and goes up when you’re back online." });
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      return wrong(res.status === 401 ? "You’ve been signed out. Sign in again and retry." : (body?.error ?? "That photo couldn’t be sent. Try again."));
    }
    router.refresh();
    done();
  }
  const camera = useCamera((photo) => void send(photo));

  async function without() {
    setError(null);
    setBusy("none");
    const r = await markDropped(ids, on).catch(() => ({ ok: false as const, error: "No connection. Try again when you’re online." }));
    if (!r.ok) return wrong(r.error);
    done("Dropped off. An email that says so is proof too: add a screenshot of it here.");
  }

  const days = [
    [today, "Today"],
    [yesterday, "Yesterday"],
  ] as const;
  const pill = (active: boolean) => `hit min-h-10 flex-1 rounded-lg px-3 text-callout font-medium ${active ? "bg-surface shadow-[var(--shadow-card)]" : "text-ink-2"}`;

  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title="Dropped off"
      description="Photograph the paper they gave you at the counter. It’s your proof if the refund never comes."
      footer={
        <div className="space-y-2">
          <button type="button" className="btn-primary h-12 w-full text-body" disabled={busy !== null || ids.length === 0} onClick={camera.open}>
            {busy === "photo" ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Camera size={18} aria-hidden />} {busy === "photo" ? "Saving…" : "Photograph it"}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-ghost h-auto min-h-11 py-2 text-accent" disabled={busy !== null || ids.length === 0} onClick={() => file.current?.click()}>
              Use one I have
            </button>
            <button type="button" className="btn-ghost h-auto min-h-11 py-2 text-accent" disabled={busy !== null || ids.length === 0} onClick={() => void without()}>
              {busy === "none" && <Loader2 size={16} className="animate-spin" aria-hidden />} I didn’t get one
            </button>
          </div>
        </div>
      }
    >
      {camera.input}
      <input
        ref={file}
        type="file"
        accept="image/*,application/pdf,.heic,.heif"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(e) => {
          const one = e.target.files?.[0];
          e.target.value = "";
          if (one) void send(one);
        }}
      />
      <div className="space-y-5">
        {items.length > 1 && (
          <fieldset>
            <legend className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">What went back?</legend>
            <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
              {items.map((x) => (
                <label key={x.id} className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 select-none active:bg-line">
                  <input
                    type="checkbox"
                    className="peer sr-only"
                    checked={picked.has(x.id)}
                    onChange={(e) => {
                      buzz("tick");
                      const now = new Set(picked);
                      if (e.target.checked) now.add(x.id);
                      else now.delete(x.id);
                      setPicked(now);
                    }}
                  />
                  <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-ink-3/60 text-transparent peer-checked:border-accent peer-checked:bg-accent peer-checked:text-accent-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
                    <Check size={15} strokeWidth={3} />
                  </span>
                  {x.thumbId && <img src={`/api/files/${x.thumbId}/thumb`} alt="" className="h-11 w-9 shrink-0 rounded-md border border-line object-cover object-top" />}
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-body">{x.title}</span>
                    <span className="block text-footnote text-ink-2">{x.detail}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div>
          <p id={`${id}-when`} className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">
            When?
          </p>
          <div role="group" aria-labelledby={`${id}-when`} className="flex gap-1 rounded-xl bg-surface-2 p-1">
            {days.map(([day, name]) => (
              <button key={name} type="button" aria-pressed={!other && on === day} className={pill(!other && on === day)} onClick={() => (setOther(false), setOn(day))}>
                {name}
              </button>
            ))}
            <button type="button" aria-pressed={other} className={pill(other)} onClick={() => setOther(true)}>
              {other && on !== today && on !== yesterday ? formatDate(on, "day") : "Earlier"}
            </button>
          </div>
          {other && <input type="date" aria-label="The day you dropped it off" className="input mt-2" max={today} value={on} onChange={(e) => e.target.value && setOn(e.target.value)} />}
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
