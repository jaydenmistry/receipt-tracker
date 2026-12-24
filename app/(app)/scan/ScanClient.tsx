"use client";

import { Camera, CheckCircle2, ChevronLeft, ChevronRight, CloudOff, Copy, CreditCard, FileText, ImagePlus, Info, Loader2, Mail, Plus, RotateCcw, Trash2, TriangleAlert, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/Badges";
import { FieldRow, Group, sheetInput } from "@/components/Grouped";
import { RetakeButton } from "@/components/RetakeButton";
import { Sheet } from "@/components/Sheet";
import { SwitchField } from "@/components/Switch";
import { useBusy } from "@/lib/client/busy";
import { buzz } from "@/lib/client/haptics";
import { smallCopy } from "@/lib/client/preview";
import { queueUpload } from "@/lib/client/upload-queue";
import { noticeStale } from "@/lib/client/version";
import { money, plural } from "@/lib/format";
import type { ReceiptStatus } from "@/lib/receipts/queries";
import type { PersonOption } from "@/lib/split";
import { isContact, userWho, type Who } from "@/lib/split/shares";
import { checkOn } from "../receipts/actions";

interface Picked {
  key: string;
  file: File;
  /** A small copy to show. Undefined while it's being made; null when there's nothing to show. */
  url: string | null | undefined;
  /** Too blurry to read, as far as the phone can tell. */
  blurry?: boolean;
}

type Result = { id?: string; duplicate?: boolean; error?: string; name?: string };

/** A row in "Just added": what happened to each save, updated while Claude reads. */
type Recent =
  | { key: string; kind: "saved"; id: string; status: ReceiptStatus | null }
  | { key: string; kind: "duplicate"; id: string }
  | { key: string; kind: "failed"; error: string }
  | { key: string; kind: "queued"; receipts: number };

const ACCEPT = "image/*,application/pdf,.heic,.heif";
const isPdf = (f: File) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
let keySeq = 0;

// "Just added", for coming back to it after opening one of them, also when the page was reloaded meanwhile. Forgotten after an hour.
const ADDED = "rt-added";
const HOUR = 60 * 60_000;
let kept: Recent[] = [];
let forget: ReturnType<typeof setTimeout> | undefined;
function keep(list: Recent[], userId: string) {
  kept = list.slice(0, 50);
  clearTimeout(forget);
  forget = setTimeout(() => (kept = []), HOUR);
  try {
    sessionStorage.setItem(ADDED, JSON.stringify({ userId, at: Date.now(), ids: kept.flatMap((r) => (r.kind === "saved" ? [r.id] : [])) }));
  } catch {
    // Private browsing: it lasts until the page is reloaded.
  }
}
/** The ones from before a reload. */
function keptIds(userId: string): string[] {
  try {
    const was = JSON.parse(sessionStorage.getItem(ADDED) ?? "null") as { userId: string; at: number; ids: string[] } | null;
    return was?.userId === userId && Date.now() - was.at < HOUR ? was.ids : [];
  } catch {
    return []; // On the server, or in private browsing.
  }
}

/** What was asked about, as it is now. Ones deleted since drop off the list. */
function withStatuses(list: Recent[], asked: string[], found: ReceiptStatus[]): Recent[] {
  const by = new Map(found.map((f) => [f.id, f]));
  return list.flatMap((r) => (r.kind !== "saved" || !asked.includes(r.id) ? [r] : by.has(r.id) ? [{ ...r, status: by.get(r.id)! }] : []));
}

/** Whether photos on this device are usually of several receipts. */
const SEVERAL = "rt-several";
const usually = {
  get: () => {
    try {
      return localStorage.getItem(SEVERAL) === "1";
    } catch {
      return false;
    }
  },
  set: (on: boolean) => {
    try {
      localStorage.setItem(SEVERAL, on ? "1" : "0");
    } catch {
      // Private browsing: it just isn't remembered.
    }
  },
};

/**
 * Adding receipts. The phone's own camera takes the picture; each shot lands
 * in a sheet with a tray of pages (retake one, add the next part of a long
 * receipt) and the few choices that matter, then uploads with progress. Saved
 * receipts collect under "Just added", where Claude's reading shows up live.
 */
export function ScanClient({ added, currentUserId, charge, people, aiNote, maxMb, forwardTo }: { added: ReceiptStatus[]; currentUserId: string; charge: { id: string; label: string } | null; people: PersonOption[]; aiNote: string | null; maxMb: number; forwardTo: string | null }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [selected, setSelected] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [mode, setMode] = useState<"pages" | "separate">("pages");
  /** Each photo shows several receipts, to be cut apart. */
  const [several, setSeveral] = useState(false);
  const [source, setSource] = useState<"camera" | "upload">("camera");
  const me = userWho(currentUserId);
  const [forWho, setForWho] = useState<Who[]>([me]);
  const [splitting, setSplitting] = useState(false);
  const [paidById, setPaidById] = useState(currentUserId);
  const forMe = forWho.length === 1 && forWho[0] === me;
  const [visibility, setVisibility] = useState<"household" | "private">("household");
  const [note, setNote] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [recent, setRecent] = useState<Recent[]>(() => [...added.map((s): Recent => ({ key: s.id, kind: "saved", id: s.id, status: s })), ...kept.filter((k) => !(k.kind === "saved" && added.some((s) => s.id === k.id)))]);
  // Come back to after a while away: they may have been read, checked or deleted since.
  const [arrivedWith] = useState(() => [...new Set([...recent.flatMap((r) => (r.kind === "saved" ? [r.id] : [])), ...keptIds(currentUserId)])].slice(0, 50));
  useEffect(() => keep(recent, currentUserId), [recent, currentUserId]);
  // The bank charge the next receipt is for, until it's saved.
  const [forCharge, setForCharge] = useState(charge);
  // The page's pickers start a receipt; the sheet's own add pages and retake
  // (a modal dialog makes everything outside it inert, pickers included).
  const pageCamera = useRef<HTMLInputElement>(null);
  const pageFiles = useRef<HTMLInputElement>(null);
  const sheetCamera = useRef<HTMLInputElement>(null);
  const sheetFiles = useRef<HTMLInputElement>(null);
  const replacing = useRef<number | null>(null);
  const urls = useRef(new Set<string>());

  useEffect(() => {
    const set = urls.current;
    return () => set.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  // Files shared from another app arrive via the service worker's cache.
  useEffect(() => {
    const shared = new URLSearchParams(window.location.search).get("shared");
    if (!shared) return;
    window.history.replaceState(null, "", "/scan");
    void (async () => {
      if (shared !== "1") {
        setError(shared === "none" ? "Nothing to add: the share didn't include a photo or PDF." : "Couldn't receive the shared file. Pick it here instead.");
        return;
      }
      try {
        const cache = await caches.open("rt-share");
        const keys = await cache.keys();
        const files: File[] = [];
        for (const key of keys) {
          const res = await cache.match(key);
          if (!res) continue;
          const blob = await res.blob();
          const name = decodeURIComponent(res.headers.get("x-file-name") ?? "shared");
          files.push(new File([blob], name, { type: blob.type, lastModified: Date.now() }));
          await cache.delete(key);
        }
        add(files, "upload");
      } catch {
        setError("Couldn't receive the shared file. Pick it here instead.");
      }
    })();
    // Runs once on arrival; `add` only uses setters and props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (arrivedWith.length)
      checkOn(arrivedWith).then(
        (found) =>
          setRecent((list) => {
            const here = new Set(list.map((r) => r.kind === "saved" && r.id));
            return [...withStatuses(list, arrivedWith, found), ...arrivedWith.flatMap((id): Recent[] => (here.has(id) ? [] : found.filter((f) => f.id === id).map((status) => ({ key: id, kind: "saved", id, status }))))];
          }),
        noticeStale, // Offline or signed out: what's known stays.
      );
  }, [arrivedWith]);

  // Follow what Claude makes of the receipts just saved, until it's done.
  const waitingKey = recent.flatMap((r) => (r.kind === "saved" && (!r.status || r.status.status === "processing") ? [r.id] : [])).join(",");
  useEffect(() => {
    if (!waitingKey) return;
    const ids = waitingKey.split(",");
    const started = Date.now();
    const timer = setInterval(async () => {
      if (Date.now() - started > 15 * 60_000) return clearInterval(timer);
      const found = await checkOn(ids).catch(noticeStale);
      if (!found) return; // Offline or signed out: try again next tick.
      setRecent((list) => withStatuses(list, ids, found));
      if (found.length && found.every((f) => f.status !== "processing")) buzz(found.some((f) => f.retake) ? "wrong" : "done");
    }, 3000);
    return () => clearInterval(timer);
  }, [waitingKey]);

  function pickedFrom(file: File): Picked {
    const key = `p${++keySeq}`;
    if (isPdf(file)) return { key, file, url: null };
    void smallCopy(file).then((copy) => {
      if (copy) urls.current.add(copy.url);
      setPicked((list) => list.map((p) => (p.key === key ? { ...p, url: copy?.url ?? null, blurry: copy?.blurry } : p)));
    });
    return { key, file, url: undefined };
  }
  function drop(p: Picked) {
    if (p.url) {
      URL.revokeObjectURL(p.url);
      urls.current.delete(p.url);
    }
  }

  function add(files: FileList | File[] | null, from: "camera" | "upload") {
    if (!files || files.length === 0) return;
    setError(null);
    const list = Array.from(files);
    const tooBig = list.find((f) => f.size > maxMb * 1_048_576);
    if (tooBig) {
      setError(`${tooBig.name} is over ${maxMb} MB.`);
      setSheet(true);
      return;
    }
    // Called from pickers' change events, so `picked` here is current.
    const at = replacing.current;
    replacing.current = null;
    if (at !== null && list[0] && picked[at]) {
      drop(picked[at]);
      const fresh = pickedFrom(list[0]);
      setPicked(picked.map((x, i) => (i === at ? fresh : x)));
      setSelected(at);
      return;
    }
    const all = [...picked, ...list.map(pickedFrom)];
    // Several files picked at once are usually several receipts; camera shots of one long receipt are pages.
    if (picked.length === 0) {
      setSource(from);
      setSeveral(usually.get());
      setMode(from === "upload" && list.length > 1 ? "separate" : "pages");
    }
    if (all.some((x) => isPdf(x.file)) && all.length > 1) setMode("separate");
    setPicked(all);
    setSelected(all.length - 1);
    setSheet(true);
  }

  function remove(index: number) {
    const gone = picked[index];
    if (gone) drop(gone);
    const rest = picked.filter((_, i) => i !== index);
    setPicked(rest);
    setSelected((s) => Math.max(0, Math.min(s >= index ? s - 1 : s, rest.length - 1)));
    if (rest.length === 0) setSheet(false);
  }

  function clear() {
    picked.forEach(drop);
    setPicked([]);
    setSelected(0);
    setSeveral(false);
    setProgress(null);
    setNote("");
    setError(null);
  }

  const count = picked.length;
  // Not with a bank charge: that's one receipt. A PDF can't be cut up either.
  const canCut = count > 0 && !forCharge && !picked.some((p) => isPdf(p.file));
  const cutting = several && canCut;
  const asPages = !cutting && (count <= 1 || mode === "pages");
  const receiptsCount = asPages ? 1 : count;
  const sendMode = cutting ? "split" : asPages ? "pages" : "separate";

  /** Sent only when it isn't simply mine, bought by me. */
  const bought = (): Record<string, string> => (forMe && paidById === currentUserId ? {} : { forWho: forWho.join(","), paidById });
  function pick(who: Who) {
    if (!splitting) return setForWho([who]);
    // At least one stays.
    setForWho((l) => (!l.includes(who) ? [...l, who] : l.length > 1 ? l.filter((x) => x !== who) : l));
  }

  /** No connection: keep it on the phone; components/UploadQueue sends it later. */
  async function saveForLater() {
    const fields: Record<string, string> = { mode: sendMode, source, visibility, ...bought() };
    if (note.trim()) fields.note = note.trim();
    if (forCharge && asPages) fields.chargeId = forCharge.id;
    try {
      await queueUpload({ userId: currentUserId, files: picked.map((p) => p.file), fields });
      setRecent((r) => [{ key: `r${++keySeq}`, kind: "queued", receipts: receiptsCount }, ...r]);
      if (asPages) setForCharge(null);
      clear();
      setSheet(false);
    } catch {
      setProgress(null);
      setError("No connection, and this phone couldn't save the receipt for later. Try again when you're online.");
    }
  }

  function upload() {
    if (count === 0) return;
    setError(null);
    if (canCut) usually.set(several);
    if (!navigator.onLine) return void saveForLater();
    const form = new FormData();
    for (const p of picked) form.append("files", p.file, p.file.name);
    form.set("mode", sendMode);
    form.set("source", source);
    for (const [k, x] of Object.entries(bought())) form.set(k, x);
    form.set("visibility", visibility);
    if (note.trim()) form.set("note", note.trim());
    if (forCharge && asPages) form.set("chargeId", forCharge.id);

    // XHR rather than fetch: it reports upload progress, which matters on a phone.
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/receipts");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      const body = xhr.response as { receipts?: Result[]; splits?: { id: string }[]; error?: string } | null;
      if (xhr.status >= 200 && xhr.status < 300 && body?.receipts) {
        const rows: Recent[] = body.receipts.map((r) =>
          r.error
            ? { key: `r${++keySeq}`, kind: "failed", error: r.error }
            : r.duplicate
              ? { key: `r${++keySeq}`, kind: "duplicate", id: r.id! }
              : { key: `r${++keySeq}`, kind: "saved", id: r.id!, status: null },
        );
        setRecent((list) => [...rows, ...list]);
        if (asPages && rows.some((x) => x.kind !== "failed")) setForCharge(null);
        clear();
        setSheet(false);
        // Straight on to checking what was found; several photos wait in a list.
        if (body.splits?.length === 1) router.push(`/scan/split/${body.splits[0]!.id}`);
        else if (body.splits) router.refresh();
        return;
      }
      setProgress(null);
      buzz("wrong");
      if (xhr.status === 422 && body?.receipts) setError(body.receipts.map((r) => r.error).join(" "));
      else if (xhr.status === 401) setError("You've been signed out. Sign in again and retry.");
      else setError(body?.error ?? `Upload failed (${xhr.status}).`);
    };
    xhr.onerror = () => {
      // The connection dropped: same as offline. An upload that did arrive is
      // caught as a duplicate when the queue retries it.
      void saveForLater();
    };
    setProgress(0);
    xhr.send(form);
  }

  const uploading = progress !== null;
  useBusy(count > 0 || uploading); // photos that were taken but not saved
  // Pasting a picture (a screenshot, say) is the same as picking its file. Every render, so it always adds to what's there now.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/") || isPdf(f));
      if (files.length === 0 || uploading) return;
      // Copied from a document, there's text with it: in a text field, that's what was meant.
      if ((e.target as Element | null)?.closest?.("input, textarea") && e.clipboardData?.types.includes("text/plain")) return;
      e.preventDefault();
      replacing.current = null;
      add(files, "upload");
    };
    addEventListener("paste", onPaste);
    return () => removeEventListener("paste", onPaste);
  });
  const current = picked[selected];
  const camera = source === "camera";

  return (
    <div className="mx-auto max-w-xl space-y-6">
      {aiNote && (
        <div className="flex gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-callout text-warn">
          <Info size={18} className="mt-0.5 shrink-0" aria-hidden />
          <p>{aiNote}</p>
        </div>
      )}

      {forCharge ? (
        <div className="flex items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-callout">
          <CreditCard size={18} className="shrink-0 text-accent" aria-hidden />
          <p className="min-w-0 flex-1">
            For the charge from <span className="font-medium">{forCharge.label}</span>
          </p>
          <button type="button" className="hit min-h-11 font-medium text-accent" onClick={() => setForCharge(null)}>
            Not this
          </button>
        </div>
      ) : (
        charge && (
          <Link href="/bank" data-nav="back" className="flex min-h-12 items-center gap-1 px-1 text-callout font-medium text-accent">
            <ChevronLeft size={18} aria-hidden /> Bank charges
          </Link>
        )
      )}

      <input ref={pageCamera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => (add(e.target.files, "camera"), (e.target.value = ""))} />
      <input ref={pageFiles} type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => (add(e.target.files, "upload"), (e.target.value = ""))} />

      {count > 0 && !sheet ? (
        <div className="card space-y-3 p-3">
          <div className="flex items-center gap-3">
            {picked[0]?.url ? (
              <img src={picked[0].url} alt="" className="h-14 w-11 shrink-0 rounded-lg object-cover" />
            ) : (
              <span className="flex h-14 w-11 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-ink-2">
                <FileText size={20} aria-hidden />
              </span>
            )}
            <p className="min-w-0 flex-1">
              <span className="block text-body font-medium">Not saved yet</span>
              <span className="block text-callout text-ink-2">{asPages ? plural(count, "page") : plural(count, "receipt")} waiting</span>
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary text-bad" onClick={clear}>
              Discard
            </button>
            <button type="button" className="btn-primary" onClick={() => setSheet(true)}>
              Continue
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`card flex flex-col items-center gap-5 px-6 py-10 text-center transition-colors ${dragging ? "border-accent bg-accent-soft" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            add(e.dataTransfer.files, "upload");
          }}
        >
          <div className="flex size-16 items-center justify-center rounded-3xl bg-accent-soft text-accent">
            <Camera size={30} aria-hidden />
          </div>
          <div>
            <h2 className="text-title">Photograph a receipt</h2>
            <p className="mt-1 text-callout text-ink-2">Lay it flat in good light. Got a pile? Lay them side by side and take one photo. Long ones read best 3 or 4 at a time.</p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
            <button type="button" className="btn-primary h-12 sm:min-w-44" onClick={() => pageCamera.current?.click()}>
              <Camera size={18} aria-hidden /> Take photo
            </button>
            <button type="button" className="btn-secondary h-12 sm:min-w-44" onClick={() => pageFiles.current?.click()}>
              <Upload size={18} aria-hidden /> Upload files
            </button>
          </div>
          <p className="text-footnote text-ink-3">Photos, HEIC or PDF, up to {maxMb} MB each.<span className="hidden pointer-fine:inline"> You can also drop them here, or paste a picture.</span></p>
          {forwardTo && (
            <p className="flex flex-wrap items-center justify-center gap-1.5 text-footnote text-ink-3">
              <Mail size={13} aria-hidden /> Or forward emailed receipts to <span className="font-medium text-ink-2 select-all">{forwardTo}</span>
            </p>
          )}
        </div>
      )}

      {error && !sheet && (
        <p className="flex gap-2 rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad" role="alert">
          <TriangleAlert size={18} className="shrink-0" aria-hidden /> {error}
        </p>
      )}

      {recent.length > 0 && (
        <Group title="Just added" id="g-recent" note={recent.length > 1 && waitingKey ? "Keep the receipts out until each one has a check mark, in case one needs a new photo." : undefined}>
          {recent.map((r) => (
            <RecentRow key={r.key} r={r} onRetaken={(id) => setRecent((list) => list.map((x) => (x.kind === "saved" && x.id === id ? { ...x, status: null } : x)))} />
          ))}
        </Group>
      )}

      <Sheet
        open={sheet}
        onClose={() => !uploading && setSheet(false)}
        title={cutting ? "Several receipts" : count <= 1 ? "New receipt" : asPages ? `One receipt, ${count} pages` : `${count} receipts`}
        // Always a line of it, so nothing below moves when a switch is flipped.
        description={cutting ? "You’ll see each one before it’s saved." : camera ? "A long receipt? Add a page for each part." : "Check the photo, then save."}
        footer={
          <div className="space-y-2">
            {uploading && (
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Uploading" aria-valuenow={progress ?? 0} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${progress}%` }} />
              </div>
            )}
            <button type="button" className="btn-primary h-12 w-full text-body" disabled={uploading || count === 0} onClick={upload}>
              {uploading ? (
                <>
                  <Loader2 size={18} className="animate-spin" aria-hidden /> Uploading… {progress}%
                </>
              ) : (
                cutting ? "Find the receipts" : <>Save {receiptsCount === 1 ? "receipt" : plural(receiptsCount, "receipt")}</>
              )}
            </button>
          </div>
        }
      >
        <input ref={sheetCamera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => (add(e.target.files, "camera"), (e.target.value = ""))} />
        <input ref={sheetFiles} type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => (add(e.target.files, "upload"), (e.target.value = ""))} />

        <div className="space-y-4">
          {current && (
            // The same height before there's a photo to show, so nothing below it moves.
            <div className="relative h-[34dvh] overflow-hidden rounded-2xl bg-surface-2">
              {current.url ? (
                <img src={current.url} alt={`Page ${selected + 1}`} className="size-full object-contain" />
              ) : current.url === undefined ? (
                <Loader2 size={24} className="absolute inset-0 m-auto animate-spin text-ink-3" aria-label="Opening the photo" />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-ink-2">
                  {isPdf(current.file) ? <FileText size={30} aria-hidden /> : <ImagePlus size={30} aria-hidden />}
                  <span className="line-clamp-2 text-center text-footnote break-all">{current.file.name}</span>
                </div>
              )}
              {/* Over the photo, so nothing below it moves. */}
              {current.blurry && !uploading && (
                <p role="status" className="absolute top-2 left-2 flex items-center gap-1.5 rounded-full bg-warn-soft px-3 py-1.5 text-footnote font-medium text-warn shadow-[var(--shadow-card)]">
                  <TriangleAlert size={15} className="shrink-0" aria-hidden /> {camera ? "Looks blurry. Take it again?" : "Looks blurry"}
                </p>
              )}
              {!uploading && (
                <div className="absolute right-2 bottom-2 flex gap-2">
                  {camera && (
                    <button
                      type="button"
                      className="pressable flex min-h-10 items-center gap-1.5 rounded-full bg-black/55 px-3.5 text-callout font-medium text-white backdrop-blur-md"
                      onClick={() => {
                        replacing.current = selected;
                        sheetCamera.current?.click();
                      }}
                    >
                      <RotateCcw size={16} aria-hidden /> Retake
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${asPages ? "page" : "file"} ${selected + 1}`}
                    className="pressable flex size-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md"
                    onClick={() => remove(selected)}
                  >
                    <Trash2 size={17} aria-hidden />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* The page tray. */}
          <ul className="flex gap-2 overflow-x-auto pb-1" aria-label={asPages ? "Pages" : "Files"}>
            {picked.map((p, i) => (
              <li key={p.key} className="shrink-0">
                <button
                  type="button"
                  onClick={() => setSelected(i)}
                  aria-label={`${asPages ? "Page" : "File"} ${i + 1}`}
                  aria-current={i === selected}
                  className={`pressable relative block h-[4.5rem] w-14 overflow-hidden rounded-xl border-2 bg-surface-2 ${i === selected ? "border-accent" : "border-transparent"}`}
                >
                  {p.url ? (
                    <img src={p.url} alt="" className={`size-full object-cover ${uploading ? "opacity-60" : ""}`} />
                  ) : (
                    <FileText size={20} className="mx-auto text-ink-2" aria-hidden />
                  )}
                  <span className="tnum absolute bottom-1 left-1 rounded-md bg-black/55 px-1 text-[11px] font-medium text-white">{i + 1}</span>
                </button>
              </li>
            ))}
            {!uploading && (
              <li className="shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    // A retake the camera was closed on mustn't turn this into a replace.
                    replacing.current = null;
                    (camera ? sheetCamera : sheetFiles).current?.click();
                  }}
                  className="pressable flex h-[4.5rem] w-14 flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-dashed border-line text-ink-2 hover:border-accent hover:text-accent"
                >
                  <Plus size={20} aria-hidden />
                  <span className="text-[11px] font-medium">{!camera ? "File" : cutting ? "Photo" : "Page"}</span>
                  <span className="sr-only">Add {!camera ? "a file" : cutting ? "a photo" : "a page"}</span>
                </button>
              </li>
            )}
          </ul>

          {canCut && (
            <SwitchField label={count === 1 ? "Several receipts in this photo" : "Several receipts in each photo"} detail="Each one is cut out and saved on its own" checked={several} disabled={uploading} onChange={setSeveral} className="rounded-2xl bg-surface-2" />
          )}

          {count > 1 && !cutting && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 text-callout font-medium" role="radiogroup" aria-label="How to file these">
              {(
                [
                  ["pages", `One receipt, ${count} pages`],
                  ["separate", `${count} separate receipts`],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={mode === value}
                  disabled={uploading || (value === "pages" && picked.some((p) => isPdf(p.file)))}
                  onClick={() => setMode(value)}
                  className={`min-h-10 rounded-lg px-2 transition-colors disabled:opacity-40 ${mode === value ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-ink-2"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
            {people.length > 1 && (
              <div className="px-4 py-3">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span id="scan-for" className="text-footnote font-semibold text-ink-2">
                    Who’s it for?
                  </span>
                  <button
                    type="button"
                    className="hit text-callout font-medium text-accent"
                    aria-pressed={splitting}
                    disabled={uploading}
                    onClick={() => {
                      setSplitting(!splitting);
                      if (splitting) setForWho((l) => l.slice(0, 1));
                    }}
                  >
                    {splitting ? "Just one person" : "Split it"}
                  </button>
                </div>
                <div role="group" aria-labelledby="scan-for" className="flex flex-wrap gap-2">
                  {people.map((p) => (
                    <button
                      key={p.who}
                      type="button"
                      onClick={() => pick(p.who)}
                      aria-pressed={forWho.includes(p.who)}
                      disabled={uploading}
                      className={`pressable flex min-h-10 items-center gap-2 rounded-full border py-1 pr-3.5 pl-1 text-callout ${forWho.includes(p.who) ? "border-accent bg-accent-soft text-ink" : "border-line bg-surface text-ink-2"}`}
                    >
                      <Avatar name={p.name} color={p.color} size={28} />
                      {p.who === me ? "Me" : p.short}
                    </button>
                  ))}
                </div>
                {splitting && <p className="mt-2 text-footnote text-ink-2">Split evenly. You can change that on the receipt.</p>}
              </div>
            )}
            {!(forMe && paidById === currentUserId) && (
              <FieldRow label="Paid by" htmlFor="scan-payer">
                <select id="scan-payer" className={`${sheetInput} field`} value={paidById} disabled={uploading} onChange={(e) => setPaidById(e.target.value)}>
                  {people
                    .filter((p) => !isContact(p.who))
                    .map((p) => (
                      <option key={p.who} value={p.who.slice(2)}>
                        {p.who === me ? `${p.name} (me)` : p.name}
                      </option>
                    ))}
                </select>
              </FieldRow>
            )}
            <SwitchField label="Private" detail="Only you and who it’s for see it" checked={visibility === "private"} disabled={uploading} onChange={(on) => setVisibility(on ? "private" : "household")} />
            <div className="px-4 py-3">
              <label className="mb-1.5 block text-footnote font-semibold text-ink-2" htmlFor="note">
                Note <span className="font-normal">(optional)</span>
              </label>
              <input id="note" className="input bg-surface" maxLength={500} placeholder="e.g. Birthday gift for Mom" value={note} disabled={uploading} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>

          {error && (
            <p className="flex gap-2 rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad" role="alert">
              <TriangleAlert size={18} className="shrink-0" aria-hidden /> {error}
            </p>
          )}
        </div>
      </Sheet>
    </div>
  );
}

function RecentRow({ r, onRetaken }: { r: Recent; onRetaken: (id: string) => void }) {
  const row = "flex min-h-14 items-center gap-3 px-4 py-2.5";
  if (r.kind === "queued") {
    return (
      <div className={row}>
        <CloudOff size={20} className="shrink-0 text-warn" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-body">Saved on this phone</span>
          <span className="block text-footnote text-ink-2">{r.receipts === 1 ? "Uploads" : `${plural(r.receipts, "receipt")} upload`} when you&apos;re back online</span>
        </span>
      </div>
    );
  }
  if (r.kind === "failed") {
    return (
      <div className={`${row} text-bad`}>
        <TriangleAlert size={20} className="shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 text-body">{r.error}</span>
      </div>
    );
  }
  const s = r.kind === "saved" ? r.status : null;
  const reading = r.kind === "saved" && (!s || s.status === "processing");
  const [icon, title, detail] =
    r.kind === "duplicate"
      ? [<Copy key="i" size={20} className="shrink-0 text-warn" aria-hidden />, "Already saved earlier", "Opens the one you have"]
      : reading
        ? [<Loader2 key="i" size={20} className="shrink-0 animate-spin text-accent" aria-hidden />, "Reading receipt…", "Usually takes under a minute"]
        : s?.status === "filed"
          ? [<CheckCircle2 key="i" size={20} className="shrink-0 text-good" aria-hidden />, s.merchantName ?? "Receipt", `Filed · ${money(s.totalCents)}`]
          : [<TriangleAlert key="i" size={20} className="shrink-0 text-warn" aria-hidden />, s?.merchantName ?? "Receipt", s?.status === "failed" ? "Couldn't be read" : s?.retake ? "Hard to read. Check it, or retake it" : "Something to check"];
  const link = (
    <Link href={s?.status === "needs_review" ? `/review?id=${r.id}` : `/receipts/${r.id}`} data-nav="forward" className={`${row} min-w-0 flex-1 hover:bg-surface-2`}>
      {icon}
      <span className="min-w-0 flex-1" aria-live="polite">
        <span className="block truncate text-body">{title}</span>
        <span className="block text-footnote text-ink-2">{detail}</span>
      </span>
      {!s?.retake && <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />}
    </Link>
  );
  return s?.retake ? (
    <div className="flex items-center">
      {link}
      <RetakeButton receiptId={r.id} className="btn-secondary mr-3 h-auto min-h-11 shrink-0 px-3 py-1.5 text-callout" onSent={() => onRetaken(r.id)} />
    </div>
  ) : (
    link
  );
}
