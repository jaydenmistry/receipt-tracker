"use client";

import { Camera, Images, Keyboard, Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { useCapture } from "@/components/capture/Capture";
import { FieldRow, sheetInput } from "@/components/Grouped";
import { Sheet } from "@/components/Sheet";
import { SwitchField } from "@/components/Switch";
import { parseMoney } from "@/lib/format";
import { createReturn } from "./actions";

const block = "divide-y divide-line overflow-hidden rounded-2xl bg-surface-2";

/** "Add": a photo of the slip, a screenshot of its code, or typed in when there's neither. */
export function AddReturn({ primary = false }: { /** The one thing to do on an empty page. */ primary?: boolean }) {
  const { addSlip } = useCapture();
  // Mounted afresh each time, so it never opens half filled in.
  const [sheet, setSheet] = useState({ key: 0, open: false });
  const close = () => setSheet((s) => ({ ...s, open: false }));
  const take = (files: FileList | null, from: "camera" | "upload") => {
    if (!files?.length) return;
    close();
    addSlip(files, from);
  };
  return (
    <>
      <button type="button" className={primary ? "btn-primary h-12 w-full text-body" : "btn-secondary"} aria-haspopup="dialog" onClick={() => setSheet((s) => ({ key: s.key + 1, open: true }))}>
        <Plus size={primary ? 19 : 17} aria-hidden /> {primary ? "Add a return" : "Add"}
      </button>
      {sheet.key > 0 && <AddSheet key={sheet.key} open={sheet.open} onClose={close} onPhoto={take} />}
    </>
  );
}

function AddSheet({ open, onClose, onPhoto }: { open: boolean; onClose: () => void; onPhoto: (files: FileList | null, from: "camera" | "upload") => void }) {
  const id = useId();
  const router = useRouter();
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [typing, setTyping] = useState(false);
  const [v, setV] = useState({ what: "", store: "Amazon", sendBy: "", amount: "", isPrivate: false });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const bad = v.amount.trim() !== "" && parseMoney(v.amount) === null;
  const option = "flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left text-body active:bg-line";
  // A dialog makes everything outside it inert, so its pickers are in here.
  const picker = (ref: React.RefObject<HTMLInputElement | null>, from: "camera" | "upload") => (
    <input ref={ref} type="file" className="hidden" aria-hidden tabIndex={-1} {...(from === "camera" ? { accept: "image/*", capture: "environment" as const } : { accept: "image/*,application/pdf,.heic,.heif", multiple: true })} onChange={(e) => (onPhoto(e.target.files, from), (e.target.value = ""))} />
  );
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add a return"
      description={typing ? undefined : "The slip you print, or a screenshot of the code for the store."}
      footer={
        typing ? (
          <div className="flex gap-2">
            <button type="button" className="btn-secondary h-12 flex-1" onClick={() => setTyping(false)}>
              Back
            </button>
            <button type="submit" form={`${id}-form`} className="btn-primary h-12 flex-1 text-body" disabled={pending || bad || (!v.what.trim() && !v.store.trim())}>
              {pending && <Loader2 size={17} className="animate-spin" aria-hidden />} Save
            </button>
          </div>
        ) : undefined
      }
    >
      {picker(camera, "camera")}
      {picker(files, "upload")}
      {!typing ? (
        <div className={block}>
          <button type="button" className={`${option} pointer-fine:hidden`} onClick={() => camera.current?.click()}>
            <Camera size={20} className="shrink-0 text-accent" aria-hidden /> Photograph the slip
          </button>
          <button type="button" className={option} onClick={() => files.current?.click()}>
            <Images size={20} className="shrink-0 text-accent" aria-hidden /> Choose a photo, screenshot or PDF
          </button>
          <button type="button" className={option} onClick={() => setTyping(true)}>
            <Keyboard size={20} className="shrink-0 text-accent" aria-hidden /> Type it in
          </button>
        </div>
      ) : (
        <form
          id={`${id}-form`}
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            start(async () => {
              const r = await createReturn(v).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
              if (!r.ok) return setError(r.error);
              onClose();
              router.push(`/returns/${r.id}`);
            });
          }}
        >
          <div className={block}>
            <FieldRow label="What is it?" htmlFor={`${id}-what`}>
              <input id={`${id}-what`} className={sheetInput} placeholder="Desk lamp" maxLength={200} autoComplete="off" value={v.what} onChange={(e) => setV({ ...v, what: e.target.value })} />
            </FieldRow>
            <FieldRow label="Goes back to" htmlFor={`${id}-store`}>
              <input id={`${id}-store`} className={sheetInput} maxLength={100} autoComplete="off" value={v.store} onChange={(e) => setV({ ...v, store: e.target.value })} />
            </FieldRow>
            <FieldRow label="Last day" htmlFor={`${id}-by`}>
              <input id={`${id}-by`} type="date" className={sheetInput} value={v.sendBy} onChange={(e) => setV({ ...v, sendBy: e.target.value })} />
            </FieldRow>
            <FieldRow label="Refund" htmlFor={`${id}-amount`}>
              <input id={`${id}-amount`} className={`${sheetInput} tnum`} inputMode="decimal" placeholder="0.00" autoComplete="off" aria-invalid={bad || undefined} value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} />
            </FieldRow>
            <SwitchField label="Private" detail="Only you see it, and only you are reminded" checked={v.isPrivate} onChange={(on) => setV({ ...v, isPrivate: on })} />
          </div>
          {error && (
            <p role="alert" className="rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad">
              {error}
            </p>
          )}
        </form>
      )}
    </Sheet>
  );
}
