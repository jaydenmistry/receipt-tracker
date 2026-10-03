"use client";

import { Camera, Check, CloudOff, Copy, FileText, ImagePlus, Info, Loader2, Mail, Plus, TriangleAlert, Upload, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/Badges";
import { queueUpload } from "@/lib/client/upload-queue";
import { plural } from "@/lib/format";

interface Person {
  id: string;
  name: string;
  color: string;
}

interface Picked {
  key: string;
  file: File;
  url: string | null; // object URL for image previews
}

type Result = { id?: string; duplicate?: boolean; error?: string; name?: string };

const ACCEPT = "image/*,application/pdf,.heic,.heif";

function isPdf(f: File) {
  return f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
}

function isHeic(f: File) {
  return /\.(heic|heif)$/i.test(f.name) || f.type === "image/heic" || f.type === "image/heif";
}

export function ScanClient({ currentUserId, people, aiNote, maxMb, forwardTo }: { currentUserId: string; people: Person[]; aiNote: string | null; maxMb: number; forwardTo: string | null }) {
  const [picked, setPicked] = useState<Picked[]>([]);
  const [mode, setMode] = useState<"pages" | "separate">("pages");
  const [source, setSource] = useState<"camera" | "upload">("camera");
  const [ownerId, setOwnerId] = useState(currentUserId);
  const [visibility, setVisibility] = useState<"household" | "private">("household");
  const [note, setNote] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [results, setResults] = useState<Result[] | null>(null);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);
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

  function add(files: FileList | File[] | null, from: "camera" | "upload") {
    if (!files || files.length === 0) return;
    setError(null);
    const list = Array.from(files);
    const tooBig = list.find((f) => f.size > maxMb * 1_048_576);
    if (tooBig) {
      setError(`${tooBig.name} is over ${maxMb} MB.`);
      return;
    }
    const next = list.map((file) => {
      const url = !isPdf(file) && !isHeic(file) ? URL.createObjectURL(file) : null;
      if (url) urls.current.add(url);
      return { key: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`, file, url };
    });
    setPicked((p) => {
      const all = [...p, ...next];
      // Several files picked at once are usually several receipts; camera shots of one long receipt are pages.
      if (p.length === 0) {
        setSource(from);
        setMode(from === "upload" && list.length > 1 ? "separate" : "pages");
      }
      if (all.some((x) => isPdf(x.file)) && all.length > 1) setMode("separate");
      return all;
    });
  }

  function remove(key: string) {
    setPicked((p) => {
      const gone = p.find((x) => x.key === key);
      if (gone?.url) {
        URL.revokeObjectURL(gone.url);
        urls.current.delete(gone.url);
      }
      return p.filter((x) => x.key !== key);
    });
  }

  function reset() {
    picked.forEach((p) => p.url && URL.revokeObjectURL(p.url));
    urls.current.clear();
    setPicked([]);
    setResults(null);
    setQueued(false);
    setProgress(null);
    setNote("");
    setError(null);
  }

  /** No connection: keep it on the phone; components/UploadQueue sends it later. */
  async function saveForLater() {
    const fields: Record<string, string> = { mode: picked.length === 1 ? "pages" : mode, source, ownerId, visibility };
    if (note.trim()) fields.note = note.trim();
    try {
      await queueUpload({ userId: currentUserId, files: picked.map((p) => p.file), fields });
      setQueued(true);
    } catch {
      setError("No connection, and this phone couldn't save the receipt for later. Try again when you're online.");
    }
  }

  function upload() {
    if (picked.length === 0) return;
    setError(null);
    if (!navigator.onLine) {
      void saveForLater();
      return;
    }
    const form = new FormData();
    for (const p of picked) form.append("files", p.file, p.file.name);
    form.set("mode", picked.length === 1 ? "pages" : mode);
    form.set("source", source);
    form.set("ownerId", ownerId);
    form.set("visibility", visibility);
    if (note.trim()) form.set("note", note.trim());

    // XHR rather than fetch: it reports upload progress, which matters on a phone.
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/receipts");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      setProgress(null);
      const body = xhr.response as { receipts?: Result[]; error?: string } | null;
      if (xhr.status >= 200 && xhr.status < 300 && body?.receipts) setResults(body.receipts);
      else if (xhr.status === 422 && body?.receipts) setError(body.receipts.map((r) => r.error).join(" "));
      else if (xhr.status === 401) setError("You've been signed out. Sign in again and retry.");
      else setError(body?.error ?? `Upload failed (${xhr.status}).`);
    };
    xhr.onerror = () => {
      setProgress(null);
      // The connection dropped: same as offline. An upload that did arrive is
      // caught as a duplicate when the queue retries it.
      void saveForLater();
    };
    setProgress(0);
    xhr.send(form);
  }

  if (results) return <Done results={results} onAgain={reset} />;
  if (queued) return <SavedOffline count={picked.length} pages={picked.length === 1 || mode === "pages"} onAgain={reset} />;

  const uploading = progress !== null;
  const count = picked.length;
  const receiptsCount = count <= 1 || mode === "pages" ? 1 : count;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      {aiNote && (
        <div className="flex gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn">
          <Info size={18} className="mt-0.5 shrink-0" />
          <p>{aiNote}</p>
        </div>
      )}

      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => (add(e.target.files, "camera"), (e.target.value = ""))} />
      <input ref={filesRef} type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => (add(e.target.files, "upload"), (e.target.value = ""))} />

      {count === 0 ? (
        <div
          className={`card flex flex-col items-center gap-5 px-6 py-10 text-center transition ${dragging ? "border-accent bg-accent-soft" : ""}`}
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
            <Camera size={30} />
          </div>
          <div>
            <h2 className="text-lg font-semibold">Photograph a receipt</h2>
            <p className="mt-1 text-sm text-ink-2">Lay it flat in good light. Long receipts can be shot in several pages.</p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
            <button type="button" className="btn-primary h-12 sm:min-w-44" onClick={() => cameraRef.current?.click()}>
              <Camera size={18} /> Take photo
            </button>
            <button type="button" className="btn-secondary h-12 sm:min-w-44" onClick={() => filesRef.current?.click()}>
              <Upload size={18} /> Upload files
            </button>
          </div>
          <p className="text-xs text-ink-3">Photos, HEIC or PDF, up to {maxMb} MB each. You can also drop files here.</p>
          {forwardTo && (
            <p className="flex items-center justify-center gap-1.5 text-xs text-ink-3">
              <Mail size={13} aria-hidden /> Email receipts: forward them to <span className="select-all font-medium text-ink-2">{forwardTo}</span>
            </p>
          )}
        </div>
      ) : (
        <>
          <div className="card p-3">
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {picked.map((p, i) => (
                <li key={p.key} className="relative aspect-[3/4] overflow-hidden rounded-xl bg-surface-2">
                  {p.url ? (
                    <img src={p.url} alt={`Page ${i + 1}`} className="size-full object-cover" />
                  ) : (
                    <div className="flex size-full flex-col items-center justify-center gap-1 p-2 text-ink-2">
                      {isPdf(p.file) ? <FileText size={26} /> : <ImagePlus size={26} />}
                      <span className="line-clamp-2 text-center text-[11px] break-all">{p.file.name}</span>
                    </div>
                  )}
                  <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/55 px-1.5 text-[11px] font-medium text-white">{i + 1}</span>
                  {!uploading && (
                    <button
                      type="button"
                      onClick={() => remove(p.key)}
                      className="absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-full bg-black/55 text-white"
                      aria-label={`Remove ${p.file.name}`}
                    >
                      <X size={15} />
                    </button>
                  )}
                </li>
              ))}
              {!uploading && (
                <li className="aspect-[3/4]">
                  <button
                    type="button"
                    onClick={() => (source === "camera" ? cameraRef : filesRef).current?.click()}
                    className="flex size-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-line text-ink-2 hover:border-accent hover:text-accent"
                  >
                    <Plus size={22} />
                    <span className="text-xs font-medium">{source === "camera" ? "Add page" : "Add file"}</span>
                  </button>
                </li>
              )}
            </ul>

            {count > 1 && (
              <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 text-sm font-medium" role="radiogroup" aria-label="How to file these">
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
                    disabled={value === "pages" && picked.some((p) => isPdf(p.file))}
                    onClick={() => setMode(value)}
                    className={`min-h-10 rounded-lg px-2 transition disabled:opacity-40 ${mode === value ? "bg-surface text-ink shadow-sm" : "text-ink-2"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="card space-y-4 p-4">
            {people.length > 1 && (
              <div>
                <span className="label">Whose purchase?</span>
                <div className="flex flex-wrap gap-2">
                  {people.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setOwnerId(p.id)}
                      aria-pressed={ownerId === p.id}
                      className={`flex min-h-10 items-center gap-2 rounded-full border py-1 pr-3.5 pl-1 text-sm transition ${ownerId === p.id ? "border-accent bg-accent-soft text-ink" : "border-line text-ink-2"}`}
                    >
                      <Avatar name={p.name} color={p.color} size={28} />
                      {p.id === currentUserId ? "Me" : p.name.split(" ")[0]}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 size-5 accent-[var(--accent)]"
                checked={visibility === "private"}
                onChange={(e) => setVisibility(e.target.checked ? "private" : "household")}
              />
              <span>
                <span className="block text-[15px] font-medium">Keep private</span>
                <span className="block text-sm text-ink-2">Only the owner sees it, and it stays out of household totals for others.</span>
              </span>
            </label>
            <div>
              <label className="label" htmlFor="note">
                Note <span className="font-normal text-ink-3">(optional, helps Claude)</span>
              </label>
              <input id="note" className="input" maxLength={500} placeholder="e.g. Birthday gift for Mom" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>

          {error && (
            <p className="flex gap-2 rounded-xl bg-bad-soft px-4 py-3 text-sm text-bad" role="alert">
              <TriangleAlert size={18} className="shrink-0" /> {error}
            </p>
          )}

          <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-10 lg:bottom-4">
            <button type="button" className="btn-primary h-13 w-full text-base shadow-lg" disabled={uploading} onClick={upload}>
              {uploading ? (
                <>
                  <Loader2 size={18} className="animate-spin" /> Uploading… {progress}%
                </>
              ) : (
                <>Save {receiptsCount === 1 ? "receipt" : plural(receiptsCount, "receipt")}</>
              )}
            </button>
            {uploading && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${progress}%` }} />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function SavedOffline({ count, pages, onAgain }: { count: number; pages: boolean; onAgain: () => void }) {
  const receipts = pages ? 1 : count;
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="card flex flex-col items-center gap-3 px-6 py-8 text-center">
        <div className="flex size-14 items-center justify-center rounded-full bg-warn-soft text-warn">
          <CloudOff size={26} />
        </div>
        <h2 className="text-lg font-semibold">Saved on this phone</h2>
        <p className="text-sm text-ink-2">
          No connection right now. {receipts === 1 ? "It uploads" : `${plural(receipts, "receipt")} upload`} automatically the next time the app is open and online.
        </p>
      </div>
      <button type="button" className="btn-primary w-full" onClick={onAgain}>
        <Camera size={18} /> Scan another
      </button>
    </div>
  );
}

function Done({ results, onAgain }: { results: Result[]; onAgain: () => void }) {
  const saved = results.filter((r) => r.id && !r.duplicate);
  const dupes = results.filter((r) => r.duplicate);
  const failed = results.filter((r) => r.error);
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="card flex flex-col items-center gap-3 px-6 py-8 text-center">
        <div className="flex size-14 items-center justify-center rounded-full bg-good-soft text-good">
          <Check size={28} />
        </div>
        <h2 className="text-lg font-semibold">{saved.length ? `${saved.length === 1 ? "Receipt" : plural(saved.length, "receipt")} saved` : "Nothing new saved"}</h2>
        {saved.length > 0 && <p className="text-sm text-ink-2">Claude is reading {saved.length === 1 ? "it" : "them"} now. It usually takes under a minute.</p>}
      </div>

      <ul className="card divide-y divide-line">
        {saved.map((r) => (
          <li key={r.id}>
            <Link href={`/receipts/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
              <Loader2 size={18} className="animate-spin text-accent" />
              <span className="flex-1 text-[15px]">Reading receipt…</span>
              <span className="text-sm font-medium text-accent">View</span>
            </Link>
          </li>
        ))}
        {dupes.map((r) => (
          <li key={`d-${r.id}`}>
            <Link href={`/receipts/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
              <Copy size={18} className="text-warn" />
              <span className="flex-1 text-[15px]">Already saved earlier</span>
              <span className="text-sm font-medium text-accent">View</span>
            </Link>
          </li>
        ))}
        {failed.map((r, i) => (
          <li key={`f-${i}`} className="flex items-center gap-3 px-4 py-3 text-bad">
            <TriangleAlert size={18} />
            <span className="flex-1 text-[15px]">{r.error}</span>
          </li>
        ))}
      </ul>

      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-primary" onClick={onAgain}>
          <Camera size={18} /> Scan another
        </button>
        <Link href="/receipts" className="btn-secondary">
          All receipts
        </Link>
      </div>
    </div>
  );
}
