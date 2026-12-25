"use client";

import { ExternalLink, Lock, Trash2, Users } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { moveThroughRows } from "@/components/desk/Desk";
import { ReceiptListItem } from "@/components/ReceiptListItem";
import { Sheet } from "@/components/Sheet";
import { SwipeRow, type SwipeAction } from "@/components/SwipeRow";
import { toast } from "@/components/Toaster";
import { searchField } from "@/lib/client/search-key";
import { formatDate, money } from "@/lib/format";
import type { ReceiptRow } from "@/lib/receipts/queries";
import { deleteReceipt, restoreReceipt, setReceiptVisibility } from "./actions";

export interface ReceiptGroup {
  key: string;
  label: string;
  total: string;
  rows: ReceiptRow[];
}

const nameOf = (r: ReceiptRow) => r.merchantName ?? "This receipt";

/**
 * The receipts list, month by month under sticky headers. Members can swipe a
 * row (left to delete, right to make it private or shared), long-press it for
 * the same actions in a sheet, or use the buttons that show on hover and
 * keyboard focus. Deleting is undoable from the toast instead of confirmed.
 */
export function ReceiptList({ groups, today, me, canEdit, showOwner }: { groups: ReceiptGroup[]; today: string; me: string; canEdit: boolean; showOwner: boolean }) {
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [menuRow, setMenuRow] = useState<ReceiptRow | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [, start] = useTransition();

  const unhide = (id: string) =>
    setGone((s) => {
      const n = new Set(s);
      n.delete(id);
      return n;
    });

  const remove = (r: ReceiptRow) => {
    setGone((s) => new Set(s).add(r.id));
    start(async () => {
      const res = await deleteReceipt(r.id);
      if (!res.ok) {
        unhide(r.id);
        toast({ message: res.error, tone: "error" });
        return;
      }
      toast({
        message: `Deleted ${nameOf(r)}`,
        action: {
          label: "Undo",
          run: () =>
            start(async () => {
              const back = await restoreReceipt(r.id);
              if (back.ok) unhide(r.id);
              else toast({ message: back.error, tone: "error" });
            }),
        },
      });
    });
  };

  const setVisibility = (r: ReceiptRow, to: "household" | "private") =>
    start(async () => {
      const res = await setReceiptVisibility(r.id, to);
      if (!res.ok) return void toast({ message: res.error, tone: "error" });
      const { moved } = res;
      toast({
        message: to === "private" ? `${nameOf(r)} is private now` : `${nameOf(r)} is shared with the household`,
        action: { label: "Undo", run: () => start(() => setReceiptVisibility(r.id, to === "private" ? "household" : "private", { moved }).then(() => undefined)) },
      });
    });

  // What a row offers: delete, and private ⇄ shared where this person may.
  const actionsFor = (r: ReceiptRow): { leading?: SwipeAction; trailing: SwipeAction } => {
    const mine = r.ownerId === me || r.uploadedById === me;
    const leading: SwipeAction | undefined =
      r.visibility === "private"
        ? { label: "Share", icon: Users, tone: "accent", run: () => setVisibility(r, "household") }
        : mine
          ? { label: "Private", icon: Lock, tone: "accent", run: () => setVisibility(r, "private") }
          : undefined;
    return { leading, trailing: { label: "Delete", icon: Trash2, tone: "bad", removes: true, run: () => remove(r) } };
  };

  const visible = groups.map((g) => ({ ...g, rows: g.rows.filter((r) => !gone.has(r.id)) })).filter((g) => g.rows.length > 0);
  const menu = menuRow ? actionsFor(menuRow) : null;

  return (
    <div onKeyDown={(e) => void moveThroughRows(e, searchField())}>
      {visible.map((g) => (
        <section key={g.key} aria-labelledby={`m-${g.key}`}>
          <h2
            id={`m-${g.key}`}
            className="sticky top-[calc(env(safe-area-inset-top)+2.75rem)] z-10 -mx-4 flex items-baseline justify-between bg-bg/85 px-5 pt-3 pb-2 text-footnote font-semibold text-ink-2 backdrop-blur-xl sm:-mx-6 sm:px-7 [@media(prefers-reduced-transparency:reduce)]:bg-bg"
          >
            <span>{g.label}</span>
            <span className="tnum font-normal">{g.total}</span>
          </h2>
          <ul className="card divide-y divide-line overflow-hidden">
            <AnimatePresence initial={false}>
              {g.rows.map((r) => {
                if (!canEdit)
                  return (
                    <li key={r.id}>
                      <ReceiptListItem r={r} today={today} underMonth showOwner={showOwner} />
                    </li>
                  );
                const { leading, trailing } = actionsFor(r);
                return (
                  <m.li key={r.id} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }} className="group/row relative">
                    <SwipeRow
                      leading={leading}
                      trailing={trailing}
                      onMenu={() => {
                        setMenuRow(r);
                        setMenuOpen(true);
                      }}
                    >
                      <ReceiptListItem r={r} today={today} underMonth showOwner={showOwner} className="group-hover/row:bg-surface-2 group-has-focus-visible/row:bg-surface-2" />
                      {/* Pointer and keyboard: the swipe actions as buttons, over the amount. */}
                      <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center gap-1.5 bg-linear-to-l from-surface-2 from-75% to-transparent pr-3 pl-10 opacity-0 transition-opacity duration-150 group-has-focus-visible/row:pointer-events-auto group-has-focus-visible/row:opacity-100 group-hover/row:pointer-events-auto group-hover/row:opacity-100 sm:pr-4">
                        {[leading, trailing].map(
                          (a) =>
                            a && (
                              <button
                                key={a.label}
                                type="button"
                                onClick={a.run}
                                aria-label={`${a.label}: ${nameOf(r)}`}
                                title={a.label}
                                className={`pressable flex size-9 items-center justify-center rounded-full bg-surface shadow-[var(--shadow-card)] ${a.tone === "bad" ? "text-bad" : "text-ink-2"}`}
                              >
                                <a.icon size={17} aria-hidden />
                              </button>
                            ),
                        )}
                      </div>
                    </SwipeRow>
                  </m.li>
                );
              })}
            </AnimatePresence>
          </ul>
        </section>
      ))}

      <Sheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={menuRow ? nameOf(menuRow) : "Receipt"}
        description={menuRow ? `${formatDate(menuRow.purchaseDate)} · ${money(menuRow.totalCents)}` : undefined}
      >
        {menuRow && menu && (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
            <li>
              <Link href={`/receipts/${menuRow.id}`} data-nav="forward" className="flex min-h-12 items-center gap-3 px-4 text-body active:bg-line" onClick={() => setMenuOpen(false)}>
                <ExternalLink size={19} className="text-ink-2" aria-hidden /> Open
              </Link>
            </li>
            {menu.leading && (
              <li>
                <button
                  type="button"
                  className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-body active:bg-line"
                  onClick={() => {
                    setMenuOpen(false);
                    menu.leading?.run();
                  }}
                >
                  <menu.leading.icon size={19} className="text-ink-2" aria-hidden />
                  {menuRow.visibility === "private" ? "Share with the household" : "Make private"}
                </button>
              </li>
            )}
            <li>
              <button
                type="button"
                className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-body text-bad active:bg-line"
                onClick={() => {
                  setMenuOpen(false);
                  menu.trailing.run();
                }}
              >
                <Trash2 size={19} aria-hidden /> Delete
              </button>
            </li>
          </ul>
        )}
      </Sheet>
    </div>
  );
}
