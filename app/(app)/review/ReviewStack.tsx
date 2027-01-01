"use client";

import { Check, ChevronRight, Expand, ImageOff, RotateCcw, TriangleAlert } from "lucide-react";
import { animate, m, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { DrawnCheck } from "@/components/DrawnCheck";
import { Row } from "@/components/Grouped";
import { PaperPhoto, type PhotoFocus } from "@/components/PaperPhoto";
import { PhotoButton } from "@/components/PhotoButton";
import { PhotoViewer, type ViewerPage } from "@/components/PhotoViewer";
import { toast } from "@/components/Toaster";
import { SLOP, project, releaseVelocity, rubberband, type Sample } from "@/lib/client/gesture";
import { buzz } from "@/lib/client/haptics";
import { useOwnTouches } from "@/lib/client/own-touches";
import { formatDate, money, plural } from "@/lib/format";
import { doubtedFields, reasonLabel } from "@/lib/review";
import { type Answer, answered, MAX_QUESTIONS, questionsFor } from "@/lib/questions";
import type { PurchaseOffer } from "@/lib/returns";
import { answerQuestion, approveReceipt, cutApart, deleteReceipt, rereadReceipt, restoreReceipt, unapproveReceipt, undoAnswer } from "../receipts/actions";
import { turnIntoReturn } from "../returns/actions";
import { type CategoryChoice, QuestionPanel } from "./QuestionPanel";

export interface ReviewItem {
  id: string;
  status: "needs_review" | "failed";
  merchantName: string | null;
  purchaseDate: string | null;
  totalCents: number | null;
  subtotalCents: number | null;
  taxCents: number | null;
  category: { name: string; icon: string | null; color: string | null } | null;
  reasons: string[];
  itemCount: number;
  itemsCents: number;
  pages: ViewerPage[];
  categoryId: string | null;
  /** The receipt this might be a copy of. */
  other: { merchantName: string | null; purchaseDate: string | null; totalCents: number | null; pages: ViewerPage[] } | null;
  /** Categories it's probably in. */
  likely: CategoryChoice[];
  /** For a return: the purchases it could be from. */
  purchases: PurchaseOffer[];
  /** It's one photo, so a better one can take its place. */
  canRetake: boolean;
  /** When Claude last read it. */
  readAt: string | null;
}

const name = (r: ReviewItem) => r.merchantName ?? "this receipt";
/** Its photos, and with a question about other receipts, theirs too: one swipe apart, to compare. */
function photosOf(r: ReviewItem): ViewerPage[] {
  const [q] = questionsFor(unclear(r));
  const others =
    q?.kind === "purchase"
      ? r.purchases.flatMap((p) => p.pages.map((x) => ({ ...x, label: `${formatDate(p.date)} · ${money(p.totalCents)}` })))
      : q?.kind === "duplicate" && r.other
        ? r.other.pages.map((x) => ({ ...x, label: "Already here" }))
        : [];
  return others.length ? [...r.pages.map((x) => ({ ...x, label: q?.kind === "purchase" ? "The return" : "The new one" })), ...others] : r.pages;
}
/** Which reading of it this is. */
const reading = (r: ReviewItem) => `${r.readAt} ${r.pages.map((p) => p.id).join()}`;
const canApprove = (r: ReviewItem) => r.totalCents !== null && Boolean(r.purchaseDate);
const unclear = (r: ReviewItem) => ({ status: r.status, reasons: r.reasons, totalCents: r.totalCents, purchaseDate: r.purchaseDate, categoryId: r.categoryId, hasOther: r.other !== null, hasPurchases: r.purchases.length > 0 });
/** The answer a swipe to the right gives, for questions with a plain yes. */
function yesTo(r: ReviewItem): Answer | null {
  const [q] = questionsFor(unclear(r));
  return q?.kind === "receipt" ? { kind: "receipt" } : q?.kind === "total" && q.confirm ? { kind: "total", cents: r.totalCents! } : null;
}

/**
 * Receipts to check, one at a time: the photo, then one question about what
 * wasn't clear, until nothing is left to ask and it files itself (with Undo).
 * What a question can't settle shows its fields instead, with "Looks right"
 * and "Edit". On touch, swiping right says yes and left puts it at the back,
 * as shortcuts for the same buttons.
 */
export function ReviewStack({ items, first, today, yesterday, categories }: { items: ReviewItem[]; first: string | null; today: string; yesterday: string; categories: CategoryChoice[] }) {
  const router = useRouter();
  // Optimistic layer over the server's list (which `refresh()` updates).
  // Hidden as it was when it was dealt with: read again, or with a new photo, it's to be checked again.
  const [gone, setGone] = useState<ReadonlyMap<string, string>>(new Map());
  const hide = (r: ReviewItem) => setGone((g) => new Map(g).set(r.id, reading(r)));
  const [later, setLater] = useState<string[]>([]);
  const [front, setFront] = useState<string | null>(first);
  const [moved, setMoved] = useState(false);
  const [busy, start] = useTransition();
  // Questions answered per receipt in this sitting: after a few, the rest can wait.
  const [asked, setAsked] = useState<Record<string, number>>({});

  const stack = useMemo(() => {
    const rank = (r: ReviewItem) => (r.id === front ? -1 : later.includes(r.id) ? 1 + later.indexOf(r.id) : 0);
    return items
      .filter((r) => gone.get(r.id) !== reading(r))
      .map((r, n) => ({ r, n }))
      .sort((a, b) => rank(a.r) - rank(b.r) || a.n - b.n)
      .map(({ r }) => r);
  }, [items, gone, later, front]);

  const top = stack[0];
  const unhide = (id: string) =>
    setGone((g) => {
      const next = new Map(g);
      next.delete(id);
      return next;
    });

  function approve(r: ReviewItem) {
    setMoved(true);
    hide(r);
    start(async () => {
      const res = await approveReceipt(r.id);
      if (!res.ok) {
        unhide(r.id);
        setFront(r.id);
        toast({ message: res.error, tone: "error" });
        return;
      }
      toast({
        message: `Filed ${name(r)}`,
        action: {
          label: "Undo",
          run: async () => {
            const back = await unapproveReceipt(r.id);
            if (!back.ok) return void toast({ message: back.error, tone: "error" });
            unhide(r.id);
            setFront(r.id);
          },
        },
      });
    });
  }

  function answer(r: ReviewItem, a: Answer) {
    const last = questionsFor(answered(unclear(r), a)).length === 0;
    const enough = (asked[r.id] ?? 0) + 1 >= MAX_QUESTIONS;
    setMoved(true);
    if (last) hide(r);
    else setFront(r.id); // the next question is about the same one
    start(async () => {
      const res = await answerQuestion(r.id, a);
      if (!res.ok) {
        unhide(r.id);
        setFront(r.id);
        toast({ message: res.error, tone: "error" });
        return;
      }
      setAsked((n) => ({ ...n, [r.id]: (n[r.id] ?? 0) + 1 }));
      if (!res.filed) {
        unhide(r.id);
        if (enough) skip(r);
        else setFront(r.id);
      }
      toast({
        message: res.filed ? `Filed ${name(r)}` : enough ? "Thanks. The rest can wait" : "Got it",
        action: {
          label: "Undo",
          run: async () => {
            const back = await undoAnswer(r.id);
            if (!back.ok) return void toast({ message: back.error, tone: "error" });
            unhide(r.id);
            setLater((l) => l.filter((id) => id !== r.id));
            setFront(r.id);
          },
        },
      });
    });
  }

  function remove(r: ReviewItem, why: "copy" | "not a receipt") {
    setMoved(true);
    hide(r);
    start(async () => {
      const res = await deleteReceipt(r.id);
      if (!res.ok) {
        unhide(r.id);
        toast({ message: res.error, tone: "error" });
        return;
      }
      toast({
        message: why === "copy" ? "Removed the new one" : "Deleted",
        action: {
          label: "Undo",
          run: async () => {
            const back = await restoreReceipt(r.id);
            if (!back.ok) return void toast({ message: back.error, tone: "error" });
            unhide(r.id);
            setFront(r.id);
          },
        },
      });
    });
  }

  /** A slip, or what they got for dropping something off: it opens with the returns. */
  function isReturn(r: ReviewItem) {
    start(async () => {
      const res = await turnIntoReturn(r.id);
      if (res && !res.ok) toast({ message: res.error, tone: "error" });
    });
  }

  function separate(r: ReviewItem) {
    start(async () => {
      const res = await cutApart(r.id);
      if (!res.ok) return void toast({ message: res.error, tone: "error" });
      router.push(`/scan/split/${res.splitId}`);
    });
  }

  function skip(r: ReviewItem) {
    setMoved(true);
    setFront((f) => (f === r.id ? null : f));
    setLater((l) => [...l.filter((id) => id !== r.id), r.id]);
  }

  /** Its new photo is being read: it's back here if that isn't clear either. */
  function retaken(r: ReviewItem) {
    setMoved(true);
    hide(r);
    router.refresh();
  }

  function reread(r: ReviewItem) {
    setMoved(true);
    hide(r);
    start(async () => {
      const res = await rereadReceipt(r.id);
      if (!res.ok) {
        unhide(r.id);
        toast({ message: res.error, tone: "error" });
      } else toast({ message: `Reading ${name(r)} again` });
    });
  }

  if (!top) {
    return (
      <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
        <DrawnCheck ring still={!moved} className="size-14 text-good" />
        <h2 className="text-headline">All caught up</h2>
        <p className="text-callout text-ink-2">Receipts we aren&apos;t sure about show up here.</p>
        <Link href="/receipts" className="btn-secondary mt-2">
          All receipts
        </Link>
      </div>
    );
  }

  // Everything left was put off just now: don't go round in circles.
  if (stack.every((r) => later.includes(r.id)) && top.id !== front) {
    return (
      <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
        <DrawnCheck ring still className="size-10 text-good" />
        <h2 className="text-headline">That’s all for now</h2>
        <p className="text-callout text-ink-2">{plural(stack.length, "receipt")} left for later, or for someone else.</p>
        <button type="button" className="btn-secondary mt-2" onClick={() => (setLater([]), setAsked({}))}>
          Look again
        </button>
      </div>
    );
  }

  const [question] = questionsFor(unclear(top));
  const yes = question ? yesTo(top) : null;
  return (
    <div className="mx-auto max-w-lg lg:max-w-4xl">
      <div className="mb-2 flex min-h-11 items-center justify-between px-1">
        <p className="text-footnote font-semibold text-ink-2" aria-live="polite">
          {stack.length === 1 ? "Last one" : `${plural(stack.length, "receipt")} to check`}
        </p>
        {stack.length > 1 && !question && (
          <button type="button" className="pressable -mr-2 flex min-h-11 items-center gap-0.5 rounded-lg px-2 text-callout font-medium text-accent" onClick={() => skip(top)}>
            Later <ChevronRight size={17} aria-hidden />
          </button>
        )}
      </div>

      <div className="relative">
        {/* The rest of the stack, peeking out underneath. */}
        {stack.length > 2 && <div aria-hidden className="absolute inset-x-6 -bottom-4 h-12 rounded-3xl bg-surface opacity-50 shadow-[var(--shadow-card)] ring-1 ring-[var(--hairline)]" />}
        {stack.length > 1 && <div aria-hidden className="absolute inset-x-3 -bottom-2 h-12 rounded-3xl bg-surface opacity-80 shadow-[var(--shadow-card)] ring-1 ring-[var(--hairline)]" />}
        <Card key={top.id} r={top} enter={moved} yes={question ? "Yes" : "Looks right"} onApprove={question ? yes && !busy && (() => answer(top, yes)) : canApprove(top) && (() => approve(top))} onLater={question || stack.length > 1 ? () => skip(top) : null}>
          {question && ((view) => <QuestionPanel key={`${question.kind}-${asked[top.id] ?? 0}`} onView={view} r={top} q={question} today={today} yesterday={yesterday} categories={categories} busy={busy} onAnswer={(a) => answer(top, a)} onDelete={(why) => remove(top, why)} onReturn={() => isReturn(top)} onCut={() => separate(top)} onRetaken={() => retaken(top)} onUnsure={() => skip(top)} />)}
        </Card>
      </div>

      {!question && <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] z-10 mt-6 grid grid-cols-2 gap-2 lg:bottom-4">
        {top.status === "failed" && !canApprove(top) ? (
          <>
            <button type="button" className="btn-secondary h-12 shadow-[var(--shadow-float)]" onClick={() => reread(top)}>
              <RotateCcw size={17} aria-hidden /> Read again
            </button>
            <Link href={`/receipts/${top.id}?edit=1`} data-nav="forward" className="btn-primary h-12 shadow-[var(--shadow-float)]">
              Fill it in
            </Link>
          </>
        ) : canApprove(top) ? (
          <>
            <Link href={`/receipts/${top.id}?edit=1`} data-nav="forward" className="btn-secondary h-12 shadow-[var(--shadow-float)]">
              Edit
            </Link>
            <button type="button" className="btn-primary h-12 shadow-[var(--shadow-float)]" onClick={() => approve(top)} data-approve>
              <Check size={18} aria-hidden /> Looks right
            </button>
          </>
        ) : (
          <Link href={`/receipts/${top.id}?edit=1`} data-nav="forward" className="btn-primary col-span-2 h-12 shadow-[var(--shadow-float)]">
            Add the {top.totalCents === null ? "total" : "date"}
          </Link>
        )}
      </div>}
    </div>
  );
}

/** The top card: the receipt, and the drag that files it or puts it back. */
function Card({ r, enter, yes: yesLabel, onApprove, onLater, children }: { r: ReviewItem; enter: boolean; yes: string; onApprove: (() => void) | false | null; onLater: (() => void) | null; /** What's under the photo, given a way to open any of the photos. */ children?: ((view: (photoId: string) => void) => React.ReactNode) | null }) {
  const reduce = useReducedMotion() ?? false;
  const card = useRef<HTMLDivElement>(null);
  const kind = questionsFor(unclear(r))[0]?.kind;
  const [turned, setPage] = useState<number | null>(null);
  // On a receipt in several parts, the total is on the last one.
  const page = turned ?? (kind === "total" ? r.pages.length - 1 : 0);
  const photos = photosOf(r);
  const [viewer, setViewer] = useState<{ at: number; open: boolean; focus?: PhotoFocus }>({ at: 0, open: false });
  const view = (photoId: string, focus?: PhotoFocus) => setViewer({ at: Math.max(0, photos.findIndex((p) => p.id === photoId)), open: true, focus });
  const viewed = photos[viewer.at] ?? photos[0];
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-400, 0, 400], [-5, 0, 5]);
  const yes = useTransform(x, [16, 110], [0, 1]);
  const no = useTransform(x, [-16, -110], [0, 1]);
  const approvable = Boolean(onApprove);
  const g = useRef<{ id: number; x0: number; y0: number; mode: "pending" | "drag" | "scroll"; samples: Sample[]; armed: boolean } | null>(null);
  useOwnTouches(card, () => g.current?.mode === "drag");
  const dragged = useRef(false);

  const doubted = doubtedFields(r.reasons);
  const flag = (f: string) => doubted.has(f);
  const shown = r.pages[page] ?? r.pages[0];
  /** Asking whether it's a copy: the two next to each other, small enough that both answers fit under them. */
  const pair = kind === "duplicate" && r.other ? [{ label: "The new one", of: "the new receipt", x: r }, { label: "Already here", of: "the receipt we have", x: r.other }] : null;
  const itemsOff = r.itemCount > 0 && r.subtotalCents !== null && r.itemsCents !== r.subtotalCents;

  /** Throw the card off one side, then act. Reduced motion skips the throw. */
  const fling = (dir: 1 | -1, velocity: number, then: () => void) => {
    if (reduce) return then();
    const width = card.current?.offsetWidth ?? 400;
    animate(x, dir * (width + 120), { type: "spring", bounce: 0, duration: 0.3, velocity }).then(then);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    // A sheet opened from the card is inside it, but isn’t it.
    if (e.pointerType === "mouse" || g.current || (e.target as Element).closest("dialog")) return;
    x.stop();
    g.current = { id: e.pointerId, x0: e.clientX - x.get(), y0: e.clientY, mode: "pending", samples: [{ t: e.timeStamp, v: e.clientX }], armed: false };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || e.pointerId !== s.id || s.mode === "scroll") return;
    const dx = e.clientX - s.x0;
    if (s.mode === "pending") {
      const dy = e.clientY - s.y0;
      if (Math.abs(dx - x.get()) < SLOP && Math.abs(dy) < SLOP) return;
      if (Math.abs(dy) > Math.abs(dx - x.get())) {
        s.mode = "scroll";
        return;
      }
      s.mode = "drag";
      s.x0 += Math.sign(dx - x.get()) * SLOP; // no jump: track from where the drag began
      dragged.current = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    const width = card.current?.offsetWidth ?? 400;
    let next = e.clientX - s.x0;
    // A way that isn't open resists instead of moving freely.
    if ((next > 0 && !approvable) || (next < 0 && !onLater)) next = rubberband(next, width);
    x.set(next);
    s.samples.push({ t: e.timeStamp, v: e.clientX });
    if (s.samples.length > 6) s.samples.shift();
    const armed = (next > width * 0.35 && approvable) || (next < -width * 0.35 && Boolean(onLater));
    if (armed !== s.armed) {
      s.armed = armed;
      if (armed) buzz("tick");
    }
  };

  const onPointerEnd = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || e.pointerId !== s.id) return;
    g.current = null;
    if (s.mode !== "drag") return;
    const v = e.type === "pointerup" ? releaseVelocity(s.samples, e.timeStamp) : 0;
    const width = card.current?.offsetWidth ?? 400;
    const at = x.get();
    // Snappier deceleration than scrolling: filing takes a deliberate throw, not a nudge.
    const projected = at + project(v, 0.99);
    if (onApprove && at > 0 && projected > width * 0.4) return fling(1, v, onApprove);
    if (onLater && at < 0 && projected < -width * 0.4) return fling(-1, v, onLater);
    animate(x, 0, { type: "spring", bounce: Math.abs(v) > 400 ? 0.2 : 0, duration: 0.35, velocity: v });
  };

  return (
    <m.article
      ref={card}
      aria-label={r.merchantName ?? "Receipt"}
      initial={enter ? { opacity: 0, scale: 0.96, y: 8 } : false}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ type: "spring", bounce: 0, duration: 0.35 }}
      style={{ x, rotate }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClickCapture={(e) => {
        if (dragged.current) {
          e.preventDefault();
          e.stopPropagation();
          dragged.current = false;
        }
      }}
      className="relative touch-pan-y overflow-hidden rounded-3xl bg-surface shadow-[var(--shadow-float)] ring-1 ring-[var(--hairline)] select-none lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]"
    >
      {/* What letting go would do, fading in with the drag. */}
      <m.span aria-hidden style={{ opacity: yes }} className="pointer-events-none absolute top-4 left-4 z-10 flex items-center gap-1 rounded-full bg-good px-3 py-1.5 text-callout font-semibold text-surface shadow-[var(--shadow-card)]">
        <Check size={16} /> {yesLabel}
      </m.span>
      <m.span aria-hidden style={{ opacity: no }} className="pointer-events-none absolute top-4 right-4 z-10 rounded-full bg-ink-2 px-3 py-1.5 text-callout font-semibold text-surface shadow-[var(--shadow-card)]">
        Later
      </m.span>

      <div className="bg-surface-2 p-2 lg:flex lg:items-center lg:justify-center">
        {pair ? (
          <div className="grid w-full grid-cols-2 gap-2 p-1">
            {pair.map(({ label, of, x: one }) => (
              <figure key={label} className="min-w-0 text-center">
                {one.pages[0] ? (
                  <PhotoButton id={one.pages[0].id} of={of} className="h-[24dvh] w-full rounded-xl border border-line lg:h-80" onOpen={() => view(one.pages[0]!.id)} />
                ) : (
                  <span className="flex h-[24dvh] items-center justify-center gap-1.5 rounded-xl border border-line text-callout text-ink-3 lg:h-80">
                    <ImageOff size={16} aria-hidden /> No photo
                  </span>
                )}
                <figcaption className="mt-1.5">
                  <span className="block text-callout font-medium">{label}</span>
                  <span className="block truncate text-footnote text-ink-2">{one.merchantName ?? "Unknown store"}</span>
                  <span className="tnum block text-footnote text-ink-2">
                    {formatDate(one.purchaseDate)} · {money(one.totalCents)}
                  </span>
                </figcaption>
              </figure>
            ))}
          </div>
        ) : shown && kind !== "receipt" && kind !== "several" && kind !== "purchase" ? (
          // Something to read on it, so the paper is as large as it can be.
          <PaperPhoto
            key={`${shown.id}-${kind}`}
            page={shown}
            alt={`Receipt from ${r.merchantName ?? "an unknown store"}`}
            start={kind === "total" ? "total" : "top"}
            look={kind === "total" ? `/api/receipts/${r.id}/total?page=${shown.id}` : null}
            onOpen={(focus) => view(shown.id, focus)}
            className="h-[32dvh] w-full lg:h-[min(70dvh,40rem)]"
          />
        ) : shown ? (
          <button type="button" onClick={() => view(shown.id)} aria-haspopup="dialog" aria-label="View the photo full screen" className="group relative block w-full cursor-zoom-in">
            <img
              data-photo={shown.id}
              src={`/api/files/${shown.id}/display`}
              alt={`Receipt from ${r.merchantName ?? "an unknown store"}`}
              width={shown.width ?? undefined}
              height={shown.height ?? undefined}
              draggable={false}
              className="mx-auto h-auto max-h-[32dvh] w-auto max-w-full rounded-lg object-contain lg:max-h-[min(70dvh,40rem)]"
            />
            <span className="absolute right-1.5 bottom-1.5 flex size-9 items-center justify-center rounded-full bg-black/45 text-white opacity-80 backdrop-blur-md group-hover:opacity-100">
              <Expand size={16} aria-hidden />
            </span>
          </button>
        ) : (
          <p className="flex h-12 items-center justify-center gap-2 text-callout text-ink-3">
            <ImageOff size={16} aria-hidden /> No photo
          </p>
        )}
        {!pair && r.pages.length > 1 && (
          <div className="mt-2 flex justify-center gap-1.5" role="group" aria-label="Pages">
            {r.pages.map((p, i) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPage(i)}
                aria-label={`Page ${p.pageNo}`}
                aria-pressed={i === page}
                className={`pressable size-11 overflow-hidden rounded-lg border-2 ${i === page ? "border-accent" : "border-transparent"}`}
              >
                <img src={`/api/files/${p.id}/thumb`} alt="" className="size-full object-cover object-top" />
              </button>
            ))}
          </div>
        )}
      </div>

      {children ? children(view) : <div className="min-w-0">
        <ul className="space-y-1 bg-warn-soft/60 px-4 py-3 text-callout text-warn">
          {r.reasons.map((reason) => (
            <li key={reason} className="flex gap-2">
              <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
              {reasonLabel(reason)}
            </li>
          ))}
        </ul>
        <div className="divide-y divide-line">
          <Row label="Store" flag={flag("merchantName")}>
            <span className="block truncate">{r.merchantName ?? "Not found"}</span>
          </Row>
          <Row label="Date" flag={flag("purchaseDate")}>
            {r.purchaseDate ? formatDate(r.purchaseDate, "long") : "Not found"}
          </Row>
          {(flag("subtotal") || itemsOff) && r.subtotalCents !== null && (
            <Row label="Subtotal" flag={flag("subtotal")}>
              <span className="tnum">{money(r.subtotalCents)}</span>
            </Row>
          )}
          {flag("tax") && r.taxCents !== null && (
            <Row label="Tax" flag>
              <span className="tnum">{money(r.taxCents)}</span>
            </Row>
          )}
          <Row label="Total" flag={flag("total")}>
            <span className="tnum font-semibold text-ink">{r.totalCents === null ? "Not found" : money(r.totalCents)}</span>
          </Row>
          {r.itemCount > 0 && (
            <Row label="Items" flag={flag("items")}>
              <span className="tnum">
                {plural(r.itemCount, "item")} · {money(r.itemsCents)}
              </span>
            </Row>
          )}
          <Row label="Category" flag={flag("categoryId")}>
            {r.category ? (
              <span className="inline-flex items-center gap-1.5">
                <CategoryIcon icon={r.category.icon} color={r.category.color} size="sm" />
                {r.category.name}
              </span>
            ) : (
              "None"
            )}
          </Row>
        </div>
      </div>}

      {viewed && (
        <PhotoViewer
          pages={photos}
          index={photos.indexOf(viewed)}
          onIndex={(at) => {
            setViewer((v) => ({ ...v, at }));
            // Its own pages turn underneath as well.
            if (at < r.pages.length) setPage(at);
          }}
          open={viewer.open}
          onClose={() => setViewer((v) => ({ ...v, open: false }))}
          source={() => card.current?.querySelector<HTMLElement>(`[data-photo="${viewed.id}"]`) ?? null}
          focus={viewer.focus}
          downloadHref={`/api/files/${viewed.id}/original`}
        />
      )}
    </m.article>
  );
}
