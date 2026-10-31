"use client";

import { Check, CheckCircle2, ChevronRight, Expand, ImageOff, RotateCcw, TriangleAlert } from "lucide-react";
import { animate, m, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { Row } from "@/components/Grouped";
import { PhotoViewer, type ViewerPage } from "@/components/PhotoViewer";
import { toast } from "@/components/Toaster";
import { SLOP, project, releaseVelocity, rubberband, type Sample } from "@/lib/client/gesture";
import { formatDate, money, plural } from "@/lib/format";
import { doubtedFields, reasonLabel } from "@/lib/review";
import { approveReceipt, rereadReceipt, unapproveReceipt } from "../receipts/actions";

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
}

const name = (r: ReviewItem) => r.merchantName ?? "this receipt";
const canApprove = (r: ReviewItem) => r.totalCents !== null && Boolean(r.purchaseDate);

/**
 * Receipts to check, one at a time: the photo, then the fields Claude was
 * unsure of, marked. "Looks right" files it (with Undo), "Edit" opens it.
 * On touch, swiping the card right files it and left puts it at the back,
 * as shortcuts for the same buttons.
 */
export function ReviewStack({ items }: { items: ReviewItem[] }) {
  // Optimistic layer over the server's list (which `refresh()` updates).
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [later, setLater] = useState<string[]>([]);
  const [front, setFront] = useState<string | null>(null);
  const [moved, setMoved] = useState(false);
  const [, start] = useTransition();

  const stack = useMemo(() => {
    const rank = (r: ReviewItem) => (r.id === front ? -1 : later.includes(r.id) ? 1 + later.indexOf(r.id) : 0);
    return items
      .filter((r) => !gone.has(r.id))
      .map((r, n) => ({ r, n }))
      .sort((a, b) => rank(a.r) - rank(b.r) || a.n - b.n)
      .map(({ r }) => r);
  }, [items, gone, later, front]);

  const top = stack[0];
  const unhide = (id: string) =>
    setGone((g) => {
      const next = new Set(g);
      next.delete(id);
      return next;
    });

  function approve(r: ReviewItem) {
    setMoved(true);
    setGone((g) => new Set(g).add(r.id));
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

  function skip(r: ReviewItem) {
    setMoved(true);
    setFront((f) => (f === r.id ? null : f));
    setLater((l) => [...l.filter((id) => id !== r.id), r.id]);
  }

  function reread(r: ReviewItem) {
    setMoved(true);
    setGone((g) => new Set(g).add(r.id));
    start(async () => {
      const res = await rereadReceipt(r.id);
      if (!res.ok) {
        unhide(r.id);
        toast({ message: res.error, tone: "error" });
      } else toast({ message: `Claude is reading ${name(r)} again` });
    });
  }

  if (!top) {
    return (
      <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
        <CheckCircle2 size={36} className="text-good" aria-hidden />
        <h2 className="text-headline">All caught up</h2>
        <p className="text-callout text-ink-2">Receipts Claude isn&apos;t sure about will show up here.</p>
        <Link href="/receipts" className="btn-secondary mt-2">
          All receipts
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg lg:max-w-4xl">
      <div className="mb-2 flex min-h-11 items-center justify-between px-1">
        <p className="text-footnote font-semibold text-ink-2" aria-live="polite">
          {stack.length === 1 ? "Last one" : `${plural(stack.length, "receipt")} to check`}
        </p>
        {stack.length > 1 && (
          <button type="button" className="pressable -mr-2 flex min-h-11 items-center gap-0.5 rounded-lg px-2 text-callout font-medium text-accent" onClick={() => skip(top)}>
            Later <ChevronRight size={17} aria-hidden />
          </button>
        )}
      </div>

      <div className="relative">
        {/* The rest of the stack, peeking out underneath. */}
        {stack.length > 2 && <div aria-hidden className="absolute inset-x-6 -bottom-4 h-12 rounded-3xl bg-surface opacity-50 shadow-[var(--shadow-card)] ring-1 ring-[var(--hairline)]" />}
        {stack.length > 1 && <div aria-hidden className="absolute inset-x-3 -bottom-2 h-12 rounded-3xl bg-surface opacity-80 shadow-[var(--shadow-card)] ring-1 ring-[var(--hairline)]" />}
        <Card key={top.id} r={top} enter={moved} onApprove={() => approve(top)} onLater={stack.length > 1 ? () => skip(top) : null} />
      </div>

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] z-10 mt-6 grid grid-cols-2 gap-2 lg:bottom-4">
        {top.status === "failed" && !canApprove(top) ? (
          <>
            <button type="button" className="btn-secondary h-12 shadow-[var(--shadow-float)]" onClick={() => reread(top)}>
              <RotateCcw size={17} aria-hidden /> Read again
            </button>
            <Link href={`/receipts/${top.id}`} data-nav="forward" className="btn-primary h-12 shadow-[var(--shadow-float)]">
              Fill it in
            </Link>
          </>
        ) : canApprove(top) ? (
          <>
            <Link href={`/receipts/${top.id}`} data-nav="forward" className="btn-secondary h-12 shadow-[var(--shadow-float)]">
              Edit
            </Link>
            <button type="button" className="btn-primary h-12 shadow-[var(--shadow-float)]" onClick={() => approve(top)} data-approve>
              <Check size={18} aria-hidden /> Looks right
            </button>
          </>
        ) : (
          <Link href={`/receipts/${top.id}`} data-nav="forward" className="btn-primary col-span-2 h-12 shadow-[var(--shadow-float)]">
            Add the {top.totalCents === null ? "total" : "date"}
          </Link>
        )}
      </div>
    </div>
  );
}

/** The top card: the receipt, and the drag that files it or puts it back. */
function Card({ r, enter, onApprove, onLater }: { r: ReviewItem; enter: boolean; onApprove: () => void; onLater: (() => void) | null }) {
  const reduce = useReducedMotion() ?? false;
  const card = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [viewer, setViewer] = useState(false);
  const [page, setPage] = useState(0);
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-400, 0, 400], [-5, 0, 5]);
  const yes = useTransform(x, [16, 110], [0, 1]);
  const no = useTransform(x, [-16, -110], [0, 1]);
  const approvable = canApprove(r);
  const g = useRef<{ id: number; x0: number; y0: number; mode: "pending" | "drag" | "scroll"; samples: Sample[]; armed: boolean } | null>(null);
  const dragged = useRef(false);

  const doubted = doubtedFields(r.reasons);
  const flag = (f: string) => doubted.has(f);
  const shown = r.pages[page] ?? r.pages[0];
  const itemsOff = r.itemCount > 0 && r.subtotalCents !== null && r.itemsCents !== r.subtotalCents;

  /** Throw the card off one side, then act. Reduced motion skips the throw. */
  const fling = (dir: 1 | -1, velocity: number, then: () => void) => {
    if (reduce) return then();
    const width = card.current?.offsetWidth ?? 400;
    animate(x, dir * (width + 120), { type: "spring", bounce: 0, duration: 0.3, velocity }).then(then);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" || g.current) return;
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
      if (armed) navigator.vibrate?.(8);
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
    if (approvable && at > 0 && projected > width * 0.4) return fling(1, v, onApprove);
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
        <Check size={16} /> Looks right
      </m.span>
      <m.span aria-hidden style={{ opacity: no }} className="pointer-events-none absolute top-4 right-4 z-10 rounded-full bg-ink-2 px-3 py-1.5 text-callout font-semibold text-surface shadow-[var(--shadow-card)]">
        Later
      </m.span>

      <div className="bg-surface-2 p-2 lg:flex lg:items-center lg:justify-center">
        {shown ? (
          <button type="button" onClick={() => setViewer(true)} aria-haspopup="dialog" aria-label="View the photo full screen" className="group relative block w-full cursor-zoom-in">
            <img
              ref={img}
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
        {r.pages.length > 1 && (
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

      <div className="min-w-0">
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
      </div>

      {shown && (
        <PhotoViewer
          pages={r.pages}
          index={page}
          onIndex={setPage}
          open={viewer}
          onClose={() => setViewer(false)}
          source={() => img.current}
          downloadHref={`/api/files/${shown.id}/original`}
        />
      )}
    </m.article>
  );
}
