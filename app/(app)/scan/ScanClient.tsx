"use client";

import { Camera, CheckCircle2, ChevronLeft, ChevronRight, CloudOff, Copy, CreditCard, Info, Loader2, Mail, TriangleAlert, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useCapture } from "@/components/capture/Capture";
import { bringIn, isReading, justDone, type Recent } from "@/components/capture/recent";
import { Slips } from "@/components/capture/Slips";
import { Group } from "@/components/Grouped";
import { RetakeButton } from "@/components/RetakeButton";
import { formatDate, money, plural } from "@/lib/format";
import type { ReceiptStatus } from "@/lib/receipts/queries";
import { ShareFromIphone } from "./ShareFromIphone";

const noChange = () => () => {};
const NONE: ReceiptStatus[] = [];
const STALE = 12 * 3_600_000;
/** Apps on Android can share into this one (app/manifest.ts); on an iPhone they can't. */
const phone = () => (/Android/.test(navigator.userAgent) ? "android" : /iPhone|iPad/.test(navigator.userAgent) ? "iphone" : null);

/**
 * The Add page: what was added today, each one printed as it's done. Taking
 * the photo and saving it happen in components/capture, which every page has.
 */
export function ScanClient({ today: sent, at, charge: asked, aiNote, maxMb, forwardTo, email }: { today: ReceiptStatus[]; /** When that list was made. */ at: number; /** Opened from a bank charge with no receipt: the photo is for that one. */ charge: { id: string; label: string } | null; aiNote: string | null; maxMb: number; forwardTo: string | null; /** Their own. */ email: string }) {
  const { recent, brought, bring, lookAgain, fresh, printed, follow, takePhoto, chooseFiles, add, charge, setCharge, error, setError } = useCapture();
  const [landed, setLanded] = useState<string | null>(null);
  const on = useSyncExternalStore(noChange, phone, () => null);

  // The server's list is the truth when the page opens; the rest is followed from there. Offline, the page is a copy that can be days old.
  const [now] = useState(() => Date.now());
  const today = now - at > STALE ? NONE : sent;
  useEffect(() => bring(today), [bring, today]);
  // Gone back to, the page can be the browser's copy from before.
  useEffect(() => lookAgain(), [lookAgain]);
  const rows = brought === today ? recent : bringIn(recent, today, now);

  // Once: a refresh doesn't bring back what they said it isn't for.
  const [chargeId, label] = [asked?.id, asked?.label];
  useEffect(() => {
    if (!chargeId || !label) return;
    setCharge({ id: chargeId, label });
    return () => setCharge(null);
  }, [chargeId, label, setCharge]);

  // Files shared from another app arrive via the service worker's cache.
  useEffect(() => {
    const shared = new URLSearchParams(window.location.search).get("shared");
    if (!shared) return;
    window.history.replaceState(null, "", "/scan");
    void (async () => {
      if (shared !== "1") return setError(shared === "none" ? "Nothing to add: the share didn't include a photo or PDF." : "Couldn't receive the shared file. Pick it here instead.");
      try {
        const cache = await caches.open("rt-share");
        const files: File[] = [];
        for (const key of await cache.keys()) {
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
    // Runs once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Still "Reading…" in the list until its slip has dropped there.
  const waiting = new Set([...fresh, ...justDone(recent, rows)].map((f) => f.id));
  const reading = rows.filter((r) => isReading(r)).length;

  const buttons = (again: boolean) => (
    <div className="flex w-full flex-col gap-2">
      {/* A computer's "camera" is a file picker too, so there it's one button. */}
      <button type="button" className="btn-primary h-14 w-full text-headline pointer-fine:hidden" onClick={takePhoto}>
        <Camera size={20} aria-hidden /> {again ? "Take another" : "Take photo"}
      </button>
      <button type="button" className="btn-ghost h-auto min-h-11 w-full py-2 text-accent pointer-fine:hidden" onClick={chooseFiles}>
        Choose photos or a PDF
      </button>
      <button type="button" className="btn-primary mx-auto h-12 w-full max-w-xs pointer-coarse:hidden" onClick={chooseFiles}>
        <Upload size={18} aria-hidden /> Choose files
      </button>
      <p className="text-center text-footnote text-ink-3 pointer-coarse:hidden">{again && "Or drop them anywhere, or paste a picture. "}Photos, HEIC or PDF, up to {maxMb} MB each.</p>
    </div>
  );

  return (
    <div className="mx-auto max-w-xl space-y-6">
      {aiNote && (
        <div className="flex gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-callout text-warn">
          <Info size={18} className="mt-0.5 shrink-0" aria-hidden />
          <p>{aiNote}</p>
        </div>
      )}

      {charge ? (
        <div className="flex items-center gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-callout">
          <CreditCard size={18} className="shrink-0 text-accent" aria-hidden />
          <p className="min-w-0 flex-1">
            For the charge from <span className="font-medium">{charge.label}</span>
          </p>
          <button type="button" className="hit min-h-11 font-medium text-accent" onClick={() => setCharge(null)}>
            Not this
          </button>
        </div>
      ) : (
        asked && (
          <Link href="/bank" data-nav="back" className="flex min-h-12 items-center gap-1 px-1 text-callout font-medium text-accent">
            <ChevronLeft size={18} aria-hidden /> Bank charges
          </Link>
        )
      )}

      {error && (
        <p className="flex gap-2 rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad" role="alert">
          <TriangleAlert size={18} className="shrink-0" aria-hidden /> {error}
        </p>
      )}

      {rows.length > 0 ? (
        <>
          <Slips
            reading={reading}
            fresh={fresh}
            onPrinted={(id) => {
              setLanded(id);
              printed(id);
            }}
          />
          <Group title="Added today" id="g-recent" note={reading > 0 && rows.length > 1 ? "Keep the receipts out until each one has a check mark, in case one needs a new photo." : undefined}>
            {rows.map((r) => (
              <RecentRow key={r.key} r={r} held={r.kind === "saved" && waiting.has(r.id)} landed={r.kind === "saved" && r.id === landed} onRetaken={(id) => follow([id])} />
            ))}
          </Group>
          {buttons(true)}
        </>
      ) : (
        <div className="card flex flex-col items-center gap-5 px-6 py-10 text-center">
          <div className="flex size-16 items-center justify-center rounded-3xl bg-accent-soft text-accent">
            <Camera size={30} className="pointer-fine:hidden" aria-hidden />
            <Upload size={28} className="pointer-coarse:hidden" aria-hidden />
          </div>
          <div className="pointer-fine:hidden">
            <h2 className="text-title">Photograph a receipt</h2>
            <p className="mt-1 text-callout text-ink-2">Lay it flat in good light. Got a pile? Lay them side by side and take one photo. Long ones read best 3 or 4 at a time.</p>
          </div>
          <div className="pointer-coarse:hidden">
            <h2 className="text-title">Drop a receipt anywhere</h2>
            <p className="mt-1 text-callout text-ink-2">Or paste a picture of one, or pick the file.</p>
          </div>
          {buttons(false)}
        </div>
      )}

      {(forwardTo || on === "android") && (
        <div className="space-y-1.5 text-center text-footnote text-ink-3">
          {forwardTo && (
            <p>
              <Mail size={13} className="mr-1 mb-0.5 inline" aria-hidden />
              Or forward emailed receipts to <span className="font-medium wrap-anywhere text-ink-2 select-all">{forwardTo}</span>
            </p>
          )}
          {on === "android" && <p>You can also share a photo or PDF to Receipts from another app.</p>}
          {on === "iphone" && forwardTo && <ShareFromIphone address={forwardTo} email={email} />}
        </div>
      )}
    </div>
  );
}

function RecentRow({ r, held, landed, onRetaken }: { r: Recent; /** Done, but its slip is still being printed. */ held: boolean; landed: boolean; onRetaken: (id: string) => void }) {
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
  const reading = held || isReading(r);
  const picture = (r.kind === "saved" && r.preview) || (s?.thumbId && `/api/files/${s.thumbId}/thumb`);
  const [icon, title, detail] =
    r.kind === "duplicate"
      ? [<Copy key="i" size={20} className="shrink-0 text-warn" aria-hidden />, "Already saved earlier", "Opens the one you have"]
      : reading
        ? [<Loader2 key="i" size={20} className="shrink-0 animate-spin text-accent" aria-hidden />, "Reading receipt…", "Usually takes under a minute"]
        : s?.back
          ? [
              s.back.asksWhich ? <TriangleAlert key="i" size={20} className="shrink-0 text-warn" aria-hidden /> : <CheckCircle2 key="i" size={20} className="shrink-0 text-good" aria-hidden />,
              s.back.title,
              s.back.asksWhich ? "Which return is it for?" : s.back.droppedOn ? `Dropped off ${formatDate(s.back.droppedOn, "day")}` : s.back.sendBy ? `Send it back by ${formatDate(s.back.sendBy, "day")}` : "Added to your returns",
            ]
        : s?.status === "filed"
          ? [<CheckCircle2 key="i" size={20} className="shrink-0 text-good" aria-hidden />, s.merchantName ?? "Receipt", `Filed · ${money(s.totalCents)}`]
          : [<TriangleAlert key="i" size={20} className="shrink-0 text-warn" aria-hidden />, s?.merchantName ?? "Receipt", s?.status === "failed" ? "Couldn’t be read" : s?.retake ? "Hard to read" : "Something to check"];
  const retake = s?.retake && !reading;
  const glow = landed ? `row-landed ${s?.status === "filed" || (s?.back && !s.back.asksWhich) ? "" : "[--landed:var(--warn)]"}` : "";
  const link = (
    <Link href={s?.back ? `/returns/${s.back.id}` : s?.status === "needs_review" && !reading ? `/review?id=${r.id}` : `/receipts/${r.id}`} data-nav="forward" className={`${row} min-w-0 flex-1 hover:bg-surface-2 ${retake ? "" : glow}`}>
      {/* Which of the papers on the table this is. */}
      {picture && <img src={picture} alt="" className="h-[min(3.5rem,64px)] w-[min(2.75rem,50px)] shrink-0 rounded-lg border border-line bg-surface-2 object-cover object-top" />}
      <span className="min-w-0 flex-1" aria-live="polite">
        <span className="line-clamp-2 text-body wrap-break-word">{title}</span>
        <span className={`block text-footnote ${retake ? "text-warn" : "text-ink-2"}`}>{detail}</span>
      </span>
      {/* Beside Retake there's room for the name or for these, and the button says enough. */}
      {!retake && icon}
      {!retake && <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />}
    </Link>
  );
  return retake ? (
    <div className={`flex items-center ${glow}`}>
      {link}
      <RetakeButton receiptId={r.id} className="btn-secondary mr-3 h-auto min-h-11 shrink-0 px-3 py-1.5 text-callout" onSent={() => onRetaken(r.id)} />
    </div>
  ) : (
    link
  );
}
