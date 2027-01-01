"use client";

import { Camera, CreditCard, FileText, ImagePlus, Images, ListChecks, Loader2, Mail, Plus, RotateCcw, Trash2, TriangleAlert, Upload } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { checkOn } from "@/app/(app)/receipts/actions";
import { FieldRow, sheetInput } from "@/components/Grouped";
import { PeoplePicker } from "@/components/PeoplePicker";
import { Sheet } from "@/components/Sheet";
import { SwitchField } from "@/components/Switch";
import { toast } from "@/components/Toaster";
import { UploadQueue } from "@/components/UploadQueue";
import { useBusy } from "@/lib/client/busy";
import { buzz } from "@/lib/client/haptics";
import { smallCopy } from "@/lib/client/preview";
import { queueUpload } from "@/lib/client/upload-queue";
import { noticeStale } from "@/lib/client/version";
import { money, plural } from "@/lib/format";
import type { ReceiptStatus } from "@/lib/receipts/queries";
import type { PersonOption } from "@/lib/split";
import { choices, coversOn, coverText, evenParts, justOne, payTogether, sameWho, someoneOwes, startsWith } from "@/lib/split/choices";
import { isContact, userWho, type Who } from "@/lib/split/shares";
import { bringIn, isReading, justDone, type Recent, startReading, withStatuses } from "./recent";

interface Picked {
  key: string;
  file: File;
  /** A small copy to show. Undefined while it's being made; null when there's nothing to show. */
  url: string | null | undefined;
  /** Too blurry to read, as far as the phone can tell. */
  blurry?: boolean;
}
type Source = "camera" | "upload";
type Result = { id?: string; duplicate?: boolean; error?: string; name?: string };
interface Charge {
  id: string;
  label: string;
}

interface Capture {
  /** What was added, the last first. */
  recent: Recent[];
  /** The server's list that's already part of `recent`. */
  brought: readonly ReceiptStatus[] | null;
  bring: (today: readonly ReceiptStatus[]) => void;
  /** Asks how all of them stand right now: they may have been checked or deleted since. */
  lookAgain: () => void;
  /** Just read, and waiting to be printed on the Add page. */
  fresh: ReceiptStatus[];
  printed: (id: string) => void;
  /** These are being read from now on: cut out of a photo, or photographed again. */
  follow: (ids: string[]) => void;
  /** Opens the phone's camera. Only from a tap: browsers want one. */
  takePhoto: () => void;
  chooseFiles: () => void;
  openMenu: () => void;
  add: (files: FileList | File[] | null, from: Source) => void;
  /** The same for a slip of something that's going back to a store. */
  addSlip: (files: FileList | File[] | null, from: Source) => void;
  /** The bank charge the next receipt is for, until it's saved. */
  charge: Charge | null;
  setCharge: (c: Charge | null) => void;
  /** Said when no photo is waiting: a file that's too big, a share that didn't arrive. */
  error: string | null;
  setError: (e: string | null) => void;
  uploading: boolean;
}

const Context = createContext<Capture | null>(null);
export function useCapture(): Capture {
  const c = useContext(Context);
  if (!c) throw new Error("useCapture outside CaptureProvider");
  return c;
}

const ACCEPT = "image/*,application/pdf,.heic,.heif";
const isPdf = (f: File) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
/** Computers don't always know what an iPhone's photo is, except by its name. */
const isPhoto = (f: File) => f.type.startsWith("image/") || /\.hei[cf]$/i.test(f.name);
let keySeq = 0;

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

/** After a while away many can be done at once. The rest go straight on the list. */
const MOST_SLIPS = 3;

interface List {
  recent: Recent[];
  brought: readonly ReceiptStatus[] | null;
  fresh: ReceiptStatus[];
}

/** Any receipt that's done after this and wasn't before gets printed, unless they've been told already. */
function changed(s: List, recent: Recent[], told = false): List {
  return { ...s, recent, fresh: told ? s.fresh : [...s.fresh, ...justDone(s.recent, recent)].slice(-MOST_SLIPS) };
}

/** Pages that count what was just filed. */
const LISTS = ["/", "/receipts"];

/** Longest a receipt is asked after while someone watches: something is wrong by then. Coming back to the app asks again. */
const GIVE_UP = 15 * 60_000;

/** Saved within this long of each other, it's one pile. */
const SAME_PILE = 5 * 60_000;

/**
 * Adding receipts, from anywhere in the app: it lives in the frame around the
 * pages, so the camera opens straight from the tab bar and a photo is never
 * lost to a page that's slow to load. The phone's own camera takes the
 * picture; each shot lands in a sheet with a tray of pages (retake one, add
 * the next part of a long receipt) and the few choices that matter, then
 * uploads with progress. After that it's followed while it's being read: the
 * Add page prints it, any other page says so in a toast.
 */
export function CaptureProvider({ userId, people, cover: usualCover, maxMb, forwardTo, onGoing, children }: { userId: string; people: PersonOption[]; /** Who usually covers their things. */ cover: Who[] | null; maxMb: number; forwardTo: string | null; /** Told while the Add page is on its way. */ onGoing: (href: string, pending: boolean) => void; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [selected, setSelected] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [menu, setMenu] = useState(false);
  const [mode, setMode] = useState<"pages" | "separate">("pages");
  /** Each photo shows several receipts, to be cut apart. */
  const [several, setSeveral] = useState(false);
  /** It's a slip for something going back (app/(app)/returns), not a receipt. */
  const [slip, setSlip] = useState(false);
  const [source, setSource] = useState<Source>("camera");
  const me = userWho(userId);
  const everyone = useMemo(() => choices(people, me), [people, me]);
  /** Who they said it's for. Until they do, it's also for the people they pay together with, but not when it's private: it may be a present. */
  const [said, setSaid] = useState<Who[] | null>(null);
  const [splitting, setSplitting] = useState(false);
  const [paidById, setPaidById] = useState(userId);
  const [visibility, setVisibility] = useState<"household" | "private">("household");
  const usual = startsWith(everyone, me);
  const forWho = said ?? (visibility === "private" ? [me] : usual);
  /** Whether my part is covered, once they've said. Until then it is, but again not when it's private: whoever covers it gets to see it. */
  const [coverSaid, setCoverSaid] = useState<boolean | null>(null);
  const cover = coversOn(forWho, people, me, usualCover)[0];
  const covered = cover !== undefined && (coverSaid ?? visibility === "household");
  /** Who paid only matters if someone would owe them. */
  const owing = paidById !== userId || someoneOwes(evenParts(forWho, covered && cover), people, me);
  const payer = paidById === userId ? "you" : (people.find((p) => p.who === userWho(paidById))?.short ?? "whoever paid");
  const [note, setNote] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [charge, setCharge] = useState<Charge | null>(null);
  const [{ recent, brought, fresh }, setList] = useState<List>({ recent: [], brought: null, fresh: [] });
  const change = useCallback((f: (l: Recent[]) => Recent[], told = false) => setList((s) => changed(s, f(s.recent), told)), []);
  /** Each list the server sends counts once: by the next time the page draws, this one may know better. */
  const bring = useCallback((today: readonly ReceiptStatus[]) => setList((s) => (s.brought === today ? s : { ...changed(s, bringIn(s.recent, today, Date.now())), brought: today })), []);

  // The frame's pickers start a receipt; the sheets have their own (a modal
  // dialog makes everything outside it inert, pickers included).
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const sheetCamera = useRef<HTMLInputElement>(null);
  const sheetFiles = useRef<HTMLInputElement>(null);
  const menuCamera = useRef<HTMLInputElement>(null);
  const menuFiles = useRef<HTMLInputElement>(null);
  const replacing = useRef<number | null>(null);
  const savedAt = useRef(0);
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const set = urls.current;
    return () => set.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const [moving, start] = useTransition();
  useEffect(() => onGoing("/scan", moving), [moving, onGoing]);
  /** Where it's printed: the top of the Add page. */
  const toAddPage = () => {
    if (pathname !== "/scan") start(() => router.push("/scan"));
    else scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  const asUsual = () => {
    setSaid(null);
    setSplitting(false);
    setCoverSaid(null);
    setPaidById(userId);
    setVisibility("household");
  };

  // --- Following what was added ----------------------------------------------
  const page = useRef(pathname);
  useEffect(() => {
    page.current = pathname;
  }, [pathname]);
  const [was, setWas] = useState(pathname);
  if (was !== pathname) {
    setWas(pathname);
    if (was === "/scan") {
      // What was about to be printed is on the list next time.
      setList((s) => ({ ...s, fresh: [] }));
      if (picked.length === 0) asUsual();
    }
  }
  const list = useRef(recent);
  useEffect(() => {
    list.current = recent;
  }, [recent]);
  const lookAgain = useCallback(() => {
    const ids = list.current.flatMap((r) => (r.kind === "saved" ? [r.id] : [])).slice(0, 50);
    if (ids.length) checkOn(ids).then((found) => change((l) => withStatuses(l, ids, found)), noticeStale); // Offline or signed out: what's known stays.
  }, [change]);
  const waitingKey = recent.flatMap((r) => (isReading(r) ? [r.id] : [])).join(",");
  useEffect(() => {
    if (!waitingKey) return;
    const ids = waitingKey.split(",");
    let until = Date.now() + GIVE_UP;
    let live = true;
    const ask = async () => {
      if (document.visibilityState !== "visible" || Date.now() > until) return;
      const found = await checkOn(ids).catch(noticeStale);
      if (!found || !live) return; // Offline or signed out: again at the next tick.
      const elsewhere = page.current !== "/scan";
      change((l) => withStatuses(l, ids, found), elsewhere);
      const done = found.filter((f) => f.status !== "processing");
      const [one] = done;
      if (!one || !elsewhere) return;
      const name = one.merchantName ?? "Your receipt";
      if (done.length > 1) toast({ polite: true, message: `${done.length} receipts are in`, action: { label: "Look", run: () => router.push("/scan") } });
      else if (one.back) toast({ polite: true, message: one.back.asksWhich ? "Which return is that receipt for?" : one.back.droppedOn ? `Dropped off: ${one.back.title}` : `Return added: ${one.back.title}`, action: { label: one.back.asksWhich ? "Say which" : "Open", run: () => router.push(`/returns/${one.back!.id}`) } });
      else if (one.status === "filed") toast({ polite: true, message: `Filed ${name}, ${money(one.totalCents)}`, action: { label: "Open", run: () => router.push(`/receipts/${one.id}`) } });
      else toast({ polite: true, message: `${name} has something to check`, action: { label: "Check", run: () => router.push(`/review?id=${one.id}`) } });
      // The totals and lists in front of them count it now too.
      if (LISTS.includes(page.current)) router.refresh();
    };
    const timer = setInterval(ask, 3000);
    // Back from the camera or another app, maybe hours later: right away, not at the next tick.
    const onBack = () => {
      until = Date.now() + GIVE_UP;
      void ask();
    };
    document.addEventListener("visibilitychange", onBack);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onBack);
    };
  }, [waitingKey, change, router]);

  // --- Picking ---------------------------------------------------------------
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

  function add(chosen: FileList | File[] | null, from: Source, isSlip = false) {
    if (!chosen || chosen.length === 0) return;
    setMenu(false);
    setError(null);
    const list = Array.from(chosen);
    const tooBig = list.find((f) => f.size > maxMb * 1_048_576);
    if (tooBig) {
      setError(`${tooBig.name} is over ${maxMb} MB.`);
      if (picked.length > 0) setSheet(true);
      else toast({ message: `${tooBig.name} is over ${maxMb} MB.`, tone: "error" });
      return;
    }
    // Called from pickers' change events, so `picked` here is current.
    const at = replacing.current;
    replacing.current = null;
    if (at !== null && list[0] && picked[at]) {
      drop(picked[at]);
      const again = pickedFrom(list[0]);
      setPicked(picked.map((x, i) => (i === at ? again : x)));
      setSelected(at);
      return;
    }
    const all = [...picked, ...list.map(pickedFrom)];
    // Several files picked at once are usually several receipts; camera shots of one long receipt are pages.
    if (picked.length === 0) {
      // Who the last one was for holds through a pile, not for whatever is bought next week.
      if (Date.now() - savedAt.current > SAME_PILE) asUsual();
      setSource(from);
      setSlip(isSlip);
      setSeveral(!isSlip && usually.get());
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

  function clear(keep: readonly (string | null | undefined)[] = []) {
    picked.forEach((p) => !keep.includes(p.url) && drop(p));
    setPicked([]);
    setSelected(0);
    setSeveral(false);
    setSlip(false);
    setProgress(null);
    setNote("");
    setError(null);
  }

  // --- Saving ----------------------------------------------------------------
  const count = picked.length;
  // Not with a bank charge: that's one receipt. A PDF can't be cut up either.
  const canCut = count > 0 && !charge && !slip && !picked.some((p) => isPdf(p.file));
  const cutting = several && canCut;
  const asPages = !cutting && (count <= 1 || mode === "pages");
  const receiptsCount = asPages ? 1 : count;
  const sendMode = cutting ? "split" : asPages ? "pages" : "separate";

  /** Left out when it's simply mine, bought by me. Someone whose receipts start out another way does say so, and whether that's only how it started. */
  const bought = (): Record<string, string> => {
    if (slip) return { slip: "1" };
    if (!usualCover && usual.length === 1 && !owing && sameWho(forWho, usual)) return {};
    return { forWho: forWho.join(","), ...(covered ? { coveredBy: cover.by.join(",") } : {}), ...(owing ? { paidById } : {}), ...(said || coverSaid !== null ? {} : { assumed: "1" }) };
  };

  /** No connection: keep it on the phone; components/UploadQueue sends it later. */
  async function saveForLater() {
    const fields: Record<string, string> = { mode: sendMode, source, visibility, ...bought() };
    if (note.trim()) fields.note = note.trim();
    if (charge && asPages) fields.chargeId = charge.id;
    try {
      const id = await queueUpload({ userId, files: picked.map((p) => p.file), fields });
      change((l) => [{ key: id, at: Date.now(), kind: "queued", id, receipts: receiptsCount }, ...l]);
      if (asPages) setCharge(null);
      savedAt.current = Date.now();
      clear();
      setSheet(false);
      buzz("done");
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
    if (charge && asPages) form.set("chargeId", charge.id);

    // XHR rather than fetch: it reports upload progress, which matters on a phone.
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/receipts");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      const body = xhr.response as { receipts?: Result[]; splits?: { id: string }[]; error?: string } | null;
      if (xhr.status >= 200 && xhr.status < 300 && body?.receipts) {
        // One receipt for all the photos, or one for each in the same order.
        const previews = picked.map((p) => p.url);
        const rows = body.receipts.map((r, i): Recent => {
          const row = { key: `r${++keySeq}`, at: Date.now() };
          if (r.error) return { ...row, kind: "failed", error: r.error };
          return r.duplicate ? { ...row, kind: "duplicate", id: r.id! } : { ...row, kind: "saved", id: r.id!, status: null, preview: previews[i] };
        });
        change((l) => [...rows, ...l]);
        savedAt.current = Date.now();
        if (asPages && rows.some((x) => x.kind !== "failed")) setCharge(null);
        clear(previews.slice(0, rows.length));
        setSheet(false);
        // Straight on to checking what was found; several photos wait in a list.
        if (body.splits?.length === 1) router.push(`/scan/split/${body.splits[0]!.id}`);
        else if (body.splits && pathname === "/scan") router.refresh();
        else toAddPage();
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
    if (pathname !== "/scan" && !sheet) return;
    const onPaste = (e: ClipboardEvent) => {
      const pasted = [...(e.clipboardData?.files ?? [])].filter((f) => isPhoto(f) || isPdf(f));
      if (pasted.length === 0 || uploading) return;
      // Copied from a document, there's text with it: in a text field, that's what was meant.
      if ((e.target as Element | null)?.closest?.("input, textarea") && e.clipboardData?.types.includes("text/plain")) return;
      e.preventDefault();
      replacing.current = null;
      add(pasted, "upload");
    };
    addEventListener("paste", onPaste);
    return () => removeEventListener("paste", onPaste);
  });

  // Files dragged in from a computer's folder, onto any page. The browser would open them and leave the app.
  const [dragged, setDragged] = useState(false);
  const stillOver = useRef<ReturnType<typeof setTimeout>>(undefined);
  // A picture dragged off the page itself says it's a file as well.
  const ours = useRef(false);
  useEffect(() => {
    const mark = (e: DragEvent) => void (ours.current = e.type === "dragstart");
    addEventListener("dragstart", mark);
    addEventListener("dragend", mark);
    return () => {
      removeEventListener("dragstart", mark);
      removeEventListener("dragend", mark);
    };
  }, []);
  useEffect(() => {
    const onOver = (e: DragEvent) => {
      if (ours.current || !e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      setDragged(!uploading);
      // Comes again and again for as long as they hold it over the page. Not every browser says when they've left.
      clearTimeout(stillOver.current);
      stillOver.current = setTimeout(() => setDragged(false), 600);
    };
    const onDrop = (e: DragEvent) => {
      if (ours.current || !e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      clearTimeout(stillOver.current);
      setDragged(false);
      if (uploading) return;
      const dropped = [...e.dataTransfer.files].filter((f) => isPhoto(f) || isPdf(f));
      if (dropped.length === 0) return void toast({ message: "Only photos and PDFs can be added", tone: "error" });
      replacing.current = null;
      add(dropped, "upload");
    };
    addEventListener("dragover", onOver);
    addEventListener("drop", onDrop);
    return () => {
      removeEventListener("dragover", onOver);
      removeEventListener("drop", onDrop);
    };
  });

  // The camera was closed without a picture: perhaps they have one already.
  useEffect(() => {
    const el = camera.current;
    // The Add page has the button for that already.
    const closed = () => page.current !== "/scan" && toast({ message: "No photo taken", quiet: true, action: { label: "Use one I have", run: () => files.current?.click() } });
    el?.addEventListener("cancel", closed);
    return () => el?.removeEventListener("cancel", closed);
  }, []);

  const onSent = useCallback((gone: string[], ids: string[]) => change((l) => startReading(l.filter((r) => r.kind !== "queued" || !gone.includes(r.id)), ids, Date.now())), [change]);

  const latest = useRef({ add });
  useEffect(() => {
    latest.current = { add };
  });
  const value = useMemo<Capture>(
    () => ({
      recent,
      brought,
      bring,
      lookAgain,
      fresh,
      printed: (id) => setList((s) => ({ ...s, fresh: s.fresh.filter((x) => x.id !== id) })),
      follow: (ids) => change((l) => startReading(l, ids, Date.now())),
      takePhoto: () => camera.current?.click(),
      chooseFiles: () => files.current?.click(),
      openMenu: () => setMenu(true),
      add: (list, from) => latest.current.add(list, from),
      addSlip: (list, from) => latest.current.add(list, from, true),
      charge,
      setCharge,
      error,
      setError,
      uploading,
    }),
    [recent, brought, fresh, charge, error, uploading, change, bring, lookAgain],
  );

  const current = picked[selected];
  const fromCamera = source === "camera";
  const picker = (ref: React.RefObject<HTMLInputElement | null>, from: Source) => (
    <input ref={ref} type="file" className="hidden" aria-hidden tabIndex={-1} {...(from === "camera" ? { accept: "image/*", capture: "environment" as const } : { accept: ACCEPT, multiple: true })} onChange={(e) => (add(e.target.files, from), (e.target.value = ""))} />
  );
  const option = "flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left text-body active:bg-line";

  return (
    <Context value={value}>
      {picker(camera, "camera")}
      {picker(files, "upload")}
      {children}
      <UploadQueue userId={userId} onSent={onSent} />
      {dragged && (
        <div className="pointer-events-none fixed inset-3 z-[70] flex items-center justify-center rounded-3xl border-2 border-dashed border-accent bg-accent-soft/80">
          <p className="flex items-center gap-2 rounded-full bg-accent px-5 py-3 text-headline text-accent-ink shadow-[var(--shadow-float)]">
            <Upload size={20} aria-hidden /> Drop to add
          </p>
        </div>
      )}

      {count > 0 && !sheet && (
        <div className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-[36] mx-auto max-w-md lg:right-6 lg:bottom-6 lg:left-auto lg:mx-0 lg:w-96">
          <div className="card space-y-3 p-3 shadow-[var(--shadow-float)]">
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
                <span className="block text-callout text-ink-2">{plural(count, picked.some((p) => isPdf(p.file)) ? "file" : "photo")} waiting</span>
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn-secondary text-bad" onClick={() => clear()}>
                Discard
              </button>
              <button type="button" className="btn-primary" onClick={() => setSheet(true)}>
                Continue
              </button>
            </div>
          </div>
        </div>
      )}

      <Sheet open={menu} onClose={() => setMenu(false)} title="Add a receipt">
        {picker(menuCamera, "camera")}
        {picker(menuFiles, "upload")}
        <div className="space-y-4">
          <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
            <button type="button" className={option} onClick={() => menuCamera.current?.click()}>
              <Camera size={20} className="shrink-0 text-accent" aria-hidden /> Take a photo
            </button>
            <button type="button" className={option} onClick={() => menuFiles.current?.click()}>
              <Images size={20} className="shrink-0 text-accent" aria-hidden /> Choose photos or a PDF
            </button>
            <Link href="/scan" data-nav="forward" className={option} onClick={() => setMenu(false)}>
              <ListChecks size={20} className="shrink-0 text-accent" aria-hidden /> See what you added today
            </Link>
          </div>
          {forwardTo && (
            <p className="flex gap-3 px-4 text-callout text-ink-2">
              <Mail size={18} className="mt-0.5 shrink-0" aria-hidden />
              <span className="min-w-0">
                Or forward an emailed receipt to <span className="font-medium wrap-anywhere text-ink select-all">{forwardTo}</span>
              </span>
            </p>
          )}
        </div>
      </Sheet>

      <Sheet
        open={sheet}
        onClose={() => !uploading && setSheet(false)}
        title={cutting ? "Several receipts" : count <= 1 ? (slip ? "Return slip" : "New receipt") : asPages ? `One ${slip ? "slip" : "receipt"}, ${count} pages` : `${count} ${slip ? "slips" : "receipts"}`}
        // Always a line of it, so nothing below moves when a switch is flipped.
        description={slip ? "We read what it is, and by when it has to go back." : cutting ? "You’ll see each one before it’s saved." : fromCamera ? "A long receipt? Add a page for each part." : "Check the photo, then save."}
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
              ) : cutting ? (
                "Find the receipts"
              ) : (
                <>Save {receiptsCount === 1 ? (slip ? "slip" : "receipt") : plural(receiptsCount, slip ? "slip" : "receipt")}</>
              )}
            </button>
          </div>
        }
      >
        {picker(sheetCamera, "camera")}
        {picker(sheetFiles, "upload")}

        <div className="space-y-4">
          {charge && (
            <p className="flex items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-callout">
              <CreditCard size={18} className="shrink-0 text-accent" aria-hidden />
              <span className="min-w-0">
                For the charge from <span className="font-medium">{charge.label}</span>
              </span>
            </p>
          )}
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
                  <TriangleAlert size={15} className="shrink-0" aria-hidden /> {fromCamera ? "Looks blurry. Take it again?" : "Looks blurry"}
                </p>
              )}
              {!uploading && (
                <div className="absolute right-2 bottom-2 flex gap-2">
                  {fromCamera && (
                    <button
                      type="button"
                      className="pressable hit flex min-h-10 items-center gap-1.5 rounded-full bg-black/55 px-3.5 text-callout font-medium text-white backdrop-blur-md"
                      onClick={() => {
                        replacing.current = selected;
                        sheetCamera.current?.click();
                      }}
                    >
                      <RotateCcw size={16} aria-hidden /> Retake
                    </button>
                  )}
                  <button type="button" aria-label={`Remove ${asPages ? "page" : "file"} ${selected + 1}`} className="pressable hit flex size-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md" onClick={() => remove(selected)}>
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
                  {p.url ? <img src={p.url} alt="" className={`size-full object-cover ${uploading ? "opacity-60" : ""}`} /> : <FileText size={20} className="mx-auto text-ink-2" aria-hidden />}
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
                    (fromCamera ? sheetCamera : sheetFiles).current?.click();
                  }}
                  className="pressable flex h-[4.5rem] w-14 flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-dashed border-line text-ink-2 hover:border-accent hover:text-accent"
                >
                  <Plus size={20} aria-hidden />
                  <span className="text-[11px] font-medium">{!fromCamera ? "File" : cutting ? "Photo" : "Page"}</span>
                  <span className="sr-only">Add {!fromCamera ? "a file" : cutting ? "a photo" : "a page"}</span>
                </button>
              </li>
            )}
          </ul>

          {canCut && <SwitchField label={count === 1 ? "Several receipts in this photo" : "Several receipts in each photo"} detail="Each one is cut out and saved on its own" checked={several} disabled={uploading} onChange={setSeveral} className="rounded-2xl bg-surface-2" />}

          {count > 1 && !cutting && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 text-callout font-medium" role="radiogroup" aria-label="How to file these">
              {(
                [
                  ["pages", `One ${slip ? "slip" : "receipt"}, ${count} pages`],
                  ["separate", `${count} separate ${slip ? "slips" : "receipts"}`],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={mode === value}
                  disabled={uploading || (value === "pages" && picked.some((p) => isPdf(p.file)))}
                  onClick={() => setMode(value)}
                  className={`min-h-11 rounded-lg px-2 transition-colors disabled:opacity-40 ${mode === value ? "bg-surface text-ink shadow-[var(--shadow-card)]" : "text-ink-2"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
            {people.length > 1 && !slip && (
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
                      setSaid(splitting ? justOne(forWho, everyone) : forWho);
                    }}
                  >
                    {splitting ? "Don’t split" : "Split it"}
                  </button>
                </div>
                <PeoplePicker aria-labelledby="scan-for" choices={everyone} picked={forWho} splitting={splitting} disabled={uploading} onPick={setSaid} />
                {!splitting && everyone.some((c) => c.kind === "everyone" && sameWho(c.who, forWho)) && <p className="mt-2 text-footnote text-ink-2">Split evenly. The others will owe {payer} their share.</p>}
                {splitting && <p className="mt-2 text-footnote text-ink-2">{forWho.length > 1 ? `Split evenly between ${forWho.length} people. You can change that on the receipt.` : "Tap everyone who’s in on it."}</p>}
              </div>
            )}
            {cover && !slip && (
              <SwitchField
                label={coverText(cover, everyone, me, forWho.length === cover.of.length)}
                // Always a line of it, so nothing below moves when it's flipped.
                detail={
                  !covered
                    ? paidById === userId
                      ? "You pay for it yourself"
                      : `You’ll owe ${payer} for it`
                    : cover.by.some((w) => payTogether(people, w, userWho(paidById)))
                      ? `${payer} paid, so nobody owes for it`
                      : `They’ll owe ${payer} for it`
                }
                checked={covered}
                disabled={uploading}
                onChange={setCoverSaid}
              />
            )}
            {owing && !slip && (
              <FieldRow label="Paid by" htmlFor="scan-payer">
                <select id="scan-payer" className={`${sheetInput} field`} value={paidById} disabled={uploading} onChange={(e) => setPaidById(e.target.value)}>
                  {people
                    .filter((p) => !isContact(p.who))
                    .map((p) => (
                      <option key={p.who} value={p.who.slice(2)}>
                        {p.who === me ? "Me" : p.name}
                      </option>
                    ))}
                </select>
              </FieldRow>
            )}
            <SwitchField label="Private" detail={slip ? "Only you see it" : "Only you and who it’s for see it"} checked={visibility === "private"} disabled={uploading} onChange={(on) => setVisibility(on ? "private" : "household")} />
            <div className="px-4 py-3">
              <label className="mb-1.5 block text-footnote font-semibold text-ink-2" htmlFor="note">
                Note <span className="font-normal">(optional)</span>
              </label>
              <input id="note" className="input bg-surface" maxLength={500} placeholder={slip ? "e.g. Wrong size" : "e.g. Birthday gift for Mom"} value={note} disabled={uploading} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>

          {error && (
            <p className="flex gap-2 rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad" role="alert">
              <TriangleAlert size={18} className="shrink-0" aria-hidden /> {error}
            </p>
          )}
        </div>
      </Sheet>
    </Context>
  );
}
