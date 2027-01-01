"use client";

import { Check, ChevronLeft, ChevronRight, Loader2, Plus, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Avatar, PrivateBadge, RefundBadge, StatusBadge } from "@/components/Badges";
import { CategoryIcon } from "@/components/CategoryIcon";
import { CollapsingTitle } from "@/components/CollapsingTitle";
import { useDesk } from "@/components/desk/Desk";
import { CheckFlag, FieldRow, fieldInput, Group, Row } from "@/components/Grouped";
import { PageBody } from "@/components/PageHeader";
import { Sheet } from "@/components/Sheet";
import { SwitchField } from "@/components/Switch";
import type { ViewerPage } from "@/components/PhotoViewer";
import { useBusy } from "@/lib/client/busy";
import { formatDate, money, parseMoney } from "@/lib/format";
import { doubtedFields } from "@/lib/review";
import { called as callAll, type Choice, choices, coversOn, coverText, evenParts, nameOf, sameWho, someoneOwes, willOwe } from "@/lib/split/choices";
import { isContact, type Share, userWho, type Who } from "@/lib/split/shares";
import { TAX_TYPES } from "@/lib/taxes";
import { turnIntoReturn } from "../../returns/actions";
import { rereadReceipt, saveReceipt, type SaveReceiptInput } from "../actions";
import { deleteFromPage } from "./delete-from-page";
import { ItemSheet, type CategoryOption } from "./ItemSheet";
import { ReceiptPhoto } from "./ReceiptPhoto";
import { type SplitItem, SplitSheet, type SplitView, wholeGroup } from "./SplitSheet";

type Item = SaveReceiptInput["items"][number];
type Field = keyof SaveReceiptInput | "items";

const PAYMENT: Record<string, string> = {
  "": "Not shown",
  card: "Card",
  cash: "Cash",
  mobile: "Phone / wallet",
  gift_card: "Gift card",
  check: "Check",
  other: "Other",
};

const cents = (v: string) => (v === "" ? null : parseMoney(v));

/**
 * A receipt, read-only by default as grouped lists; Edit turns the rows into
 * fields and Done saves. Receipts Claude wasn't sure about open straight into
 * editing with the doubtful fields marked and a "Looks right" button.
 */
export function ReceiptView({
  initial,
  status,
  reviewReasons,
  editable,
  canMakePrivate,
  currentUserId,
  categories,
  split,
  splitItems,
  pages,
  pdfId,
  canRetake,
  checked,
  returned,
  banners,
  storeId,
  histories,
  cards,
  children,
}: {
  initial: SaveReceiptInput;
  status: string;
  reviewReasons: string[];
  editable: boolean;
  canMakePrivate: boolean;
  currentUserId: string;
  categories: CategoryOption[];
  split: SplitView;
  splitItems: SplitItem[];
  pages: ViewerPage[];
  pdfId: string | null;
  canRetake: boolean;
  /** Someone went over it, so there may be edits to lose. */
  checked: boolean;
  /** Lines that were given back: here, or on a return of this purchase. */
  returned: string[];
  banners: React.ReactNode;
  /** The store's page, once this receipt counts there. */
  storeId: string | null;
  /** Line id → product id, for things bought often enough to have a price history. */
  histories: Record<string, string>;
  /** Last four digits → what the household calls that card. */
  cards: Record<string, string>;
  children: React.ReactNode;
}) {
  const needsReview = status === "needs_review" || status === "failed";
  const [editing, setEditing] = useState(editable && needsReview);
  const [v, setV] = useState<SaveReceiptInput>(initial);
  const [baseline, setBaseline] = useState(() => JSON.stringify(initial));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [itemSheet, setItemSheet] = useState<{ index: number | null; key: number; open: boolean }>({ index: null, key: 0, open: false });
  const [confirm, setConfirm] = useState<"discard" | "reread" | null>(null);

  const [splitSheet, setSplitSheet] = useState({ key: 0, open: false });

  const dirty = JSON.stringify(v) !== baseline;
  useBusy(dirty || pending);
  // The list beside it, on a wide screen: other rows wait for unsaved changes, and its own row shows what's saved.
  const desk = useDesk();
  const { setUnsaved, update } = desk ?? {};
  useEffect(() => {
    setUnsaved?.(dirty);
    return () => setUnsaved?.(false);
  }, [setUnsaved, dirty]);
  const filedUnder = categories.find((c) => c.id === initial.categoryId);
  useEffect(() => {
    update?.(initial.id, {
      merchantName: initial.merchantName || null,
      purchaseDate: initial.purchaseDate || null,
      totalCents: initial.total === "" ? null : parseMoney(initial.total),
      visibility: initial.visibility,
      status,
      categoryName: filedUnder?.name ?? null,
      categoryIcon: filedUnder?.icon ?? null,
      categoryColor: filedUnder?.color ?? null,
    });
  }, [update, initial, status, filedUnder]);
  const doubted = doubtedFields(reviewReasons);
  const flag = (f: Field) => needsReview && doubted.has(f);
  const set = <K extends keyof SaveReceiptInput>(k: K, val: SaveReceiptInput[K]) => setV((s) => ({ ...s, [k]: val }));

  const category = categories.find((c) => c.id === v.categoryId);
  const categoryChanged = v.categoryId !== initial.categoryId && Boolean(v.categoryId) && Boolean(v.merchantName.trim());
  const itemsSum = useMemo(() => v.items.reduce((s, i) => s + (parseMoney(i.total) ?? 0), 0), [v.items]);
  const subtotal = cents(v.subtotal);
  const total = cents(v.total);
  const target = subtotal ?? (total !== null ? total - (cents(v.tax) ?? 0) - (cents(v.tip) ?? 0) - (cents(v.fees) ?? 0) : null);
  const itemsOff = v.items.length > 0 && target !== null && Math.abs(itemsSum - target) > 100;
  const invalid = (["subtotal", "tax", "tip", "fees", "discount", "total"] as const).some((k) => v[k] !== "" && parseMoney(v[k]) === null);

  // Who it's for lives outside the form: only what's changed in this edit is sent, so a split made meanwhile is never undone.
  const me = userWho(currentUserId);
  const payer = v.paidById ? userWho(v.paidById) : split.payer;
  // Made private while nobody has said who it's for, it's only theirs (lib/split: followPrivacy).
  const alone = split.alone && v.visibility === "private" && initial.visibility !== "private";
  const parts: Share[] = v.forWho ?? (alone ? [{ who: me, cents: null }] : split.people);
  const named = (who: Who) => split.everyone.find((p) => p.who === who);
  const called = (who: Who) => (who === me ? "Me" : (named(who)?.name ?? "Someone"));
  const options = choices(split.everyone, me);
  // People who pay together are one choice. Undefined: it's split some other way.
  const saved = split.people.length === 1 ? options.find((c) => c.key === split.people[0]!.who) : wholeGroup(split, currentUserId);
  const chosen = v.forWho || alone ? options.find((c) => sameWho(c.who, parts.map((p) => p.who))) : saved;
  const cover = chosen && coversOn(chosen.who, split.everyone, me, split.cover, split.people)[0];
  const covered = cover !== undefined && parts.some((p) => cover.of.includes(p.who) && p.coveredBy);
  const owes = chosen && total !== null && (v.forWho || v.paidById) && someoneOwes(parts, split.everyone, payer);
  // The payer becomes part of what's being said, so it's sent along.
  const say = (forWho: SaveReceiptInput["forWho"]) => setV((s) => ({ ...s, forWho, paidById: s.paidById ?? split.suggestedPayer.slice(2) }));

  const title = v.merchantName.trim() || (status === "processing" ? "Reading receipt…" : "Unknown store");

  // Filing changes the status, and the page remounts in read mode when the
  // refreshed receipt arrives; until then it stays as it is, saving.
  const [filing, setFiling] = useState(false);
  function save(markReviewed: boolean) {
    setError(null);
    if (markReviewed) setFiling(true);
    start(async () => {
      const r = await saveReceipt({ ...v, markReviewed, learnRule: v.learnRule && categoryChanged });
      if (!r.ok) {
        setFiling(false);
        return setError(r.error);
      }
      const now = { ...v, paidById: undefined, forWho: undefined };
      setV(now);
      setBaseline(JSON.stringify(now));
      if (!markReviewed) setEditing(false);
    });
  }
  const busy = pending || filing;
  const cancel = () => (dirty ? setConfirm("discard") : setEditing(false));

  // --- Header actions (also shown in the compact bar once scrolled) ---------
  const navButton = "pressable inline-flex min-h-11 items-center rounded-lg px-2 text-body text-accent disabled:text-ink-3";
  const cancelButton = (
    <button type="button" className={navButton} onClick={cancel} disabled={busy}>
      Cancel
    </button>
  );
  const trailing = !editable || status === "processing" ? undefined : editing ? (
    <button type="button" className={`${navButton} font-semibold`} onClick={() => save(false)} disabled={busy || invalid}>
      {pending && !filing ? <Loader2 size={20} className="animate-spin" aria-label="Saving" /> : "Done"}
    </button>
  ) : (
    <button type="button" className={navButton} onClick={() => setEditing(true)}>
      Edit
    </button>
  );

  const openItem = (index: number | null) => setItemSheet((s) => ({ index, key: s.key + 1, open: true }));
  const sheetItem: Item =
    itemSheet.index !== null && v.items[itemSheet.index]
      ? v.items[itemSheet.index]!
      : { description: "", normalizedName: null, quantity: 1, total: "", categoryId: null, taxType: null };

  return (
    <>
      <CollapsingTitle title={title} back={editing ? undefined : { href: "/receipts", label: "Receipts", beside: true }} leading={editing ? cancelButton : undefined} trailing={trailing}>
        <header className="mx-auto max-w-5xl px-4 pt-[env(safe-area-inset-top)] pb-4 sm:px-6 lg:pt-6">
          <div className="-mx-2 flex h-11 items-center justify-between">
            {editing ? (
              cancelButton
            ) : (
              <Link href="/receipts" data-nav="back" className={`${navButton} gap-0.5 pl-0.5 desk:invisible`}>
                <ChevronLeft size={24} aria-hidden /> Receipts
              </Link>
            )}
            {trailing}
          </div>
          <h1 className="mt-1 text-large-title tracking-[-0.022em] text-balance">
            {storeId && !editing ? (
              <Link href={`/stores/${storeId}`} data-nav="forward" className="pressable">
                {title}
                <ChevronRight size={24} className="ml-0.5 inline text-ink-3" aria-hidden />
              </Link>
            ) : (
              title
            )}
          </h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-callout text-ink-2">
            <span className="tnum font-semibold text-ink">{money(total)}</span>
            <span aria-hidden>·</span>
            <span>{formatDate(v.purchaseDate || null, "long")}</span>
            <StatusBadge status={status} />
            {(total ?? 0) < 0 && <RefundBadge />}
            {v.visibility === "private" && <PrivateBadge />}
          </p>
        </header>
      </CollapsingTitle>

      <PageBody className="pb-10">
        {banners}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div className="min-w-0 lg:sticky lg:top-[calc(env(safe-area-inset-top)+3.75rem)] lg:self-start">
            <ReceiptPhoto key={pages[0]?.id} receiptId={initial.id} pages={pages} pdfId={pdfId} canRetake={canRetake && !editing} checked={checked} editing={editing} />
          </div>

          <div className="min-w-0 space-y-6">
            {editing ? (
              <>
                <Group title="Details" id="g-details">
                  <FieldRow label="Store" htmlFor="merchant" flag={flag("merchantName")}>
                    <input id="merchant" className={fieldInput} value={v.merchantName} onChange={(e) => set("merchantName", e.target.value)} placeholder="Where was this?" />
                  </FieldRow>
                  <FieldRow label="Date" htmlFor="date" flag={flag("purchaseDate")}>
                    <input id="date" type="date" className={`${fieldInput} max-w-48`} value={v.purchaseDate} onChange={(e) => set("purchaseDate", e.target.value)} />
                  </FieldRow>
                  <FieldRow label="Category" htmlFor="category" flag={flag("categoryId")}>
                    <select
                      id="category"
                      className={`${fieldInput} field`}
                      value={v.categoryId ?? ""}
                      onChange={(e) => {
                        const id = e.target.value || null;
                        const tax = categories.find((c) => c.id === id)?.taxType ?? null;
                        setV((s) => ({ ...s, categoryId: id, taxType: s.taxType ?? tax }));
                      }}
                    >
                      <option value="">Choose…</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.depth ? `\u2003${c.name}` : c.name}
                        </option>
                      ))}
                    </select>
                  </FieldRow>
                  {categoryChanged && (
                    <SwitchField
                      label={
                        <span className="text-callout text-ink-2">
                          Always file {v.merchantName.trim()} under {category?.name}
                        </span>
                      }
                      checked={v.learnRule}
                      onChange={(on) => set("learnRule", on)}
                    />
                  )}
                  <FieldRow label="For" htmlFor="forWho">
                    <select
                      id="forWho"
                      disabled={split.fixed}
                      className={`${fieldInput} field`}
                      value={chosen?.key ?? "split"}
                      onChange={(e) => {
                        const c = options.find((o) => o.key === e.target.value);
                        if (!c || (c.key === saved?.key && !v.paidById && !split.open)) return set("forWho", undefined);
                        // Covered as it was, or as mine usually are. Not when it's private: then only the people picked here see it.
                        say(evenParts(c.who, coversOn(c.who, split.everyone, me, v.visibility === "private" ? null : split.cover, split.people)[0]));
                      }}
                    >
                      {!saved && <option value="split">Split between {split.people.length}</option>}
                      {options.map((c) => (
                        <option key={c.key} value={c.key}>
                          {nameOf(c)}
                        </option>
                      ))}
                    </select>
                  </FieldRow>
                  {cover && <SwitchField label={coverText(cover, options, me, cover.of.length === parts.length)} checked={covered} onChange={(on) => say(evenParts(chosen.who, on && cover))} />}
                  <FieldRow label="Paid by" htmlFor="paidBy">
                    <select id="paidBy" disabled={split.fixed} className={`${fieldInput} field`} value={payer} onChange={(e) => set("paidById", e.target.value.slice(2))}>
                      {split.everyone
                        .filter((p) => !isContact(p.who))
                        .map((p) => (
                          <option key={p.who} value={p.who}>
                            {p.who === userWho(currentUserId) ? "Me" : p.name}
                          </option>
                        ))}
                    </select>
                  </FieldRow>
                  {owes && <p className="px-4 py-2.5 text-footnote text-ink-2">{willOwe(callAll(options, covered ? cover.by : chosen.who, nameOf), chosen.kind === "everyone", payer === me ? "you" : called(payer), money(total))}</p>}
                  <FieldRow label="Tax deductible" htmlFor="taxType">
                    <select id="taxType" className={`${fieldInput} field`} value={v.taxType ?? ""} onChange={(e) => set("taxType", e.target.value || null)}>
                      <option value="">No</option>
                      {Object.entries(TAX_TYPES).map(([k, t]) => (
                        <option key={k} value={k}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </FieldRow>
                  <SwitchField label="Private" checked={v.visibility === "private"} disabled={!canMakePrivate && v.visibility !== "private"} onChange={(on) => set("visibility", on ? "private" : "household")} />
                </Group>

                <Group title="Amounts" id="g-amounts">
                  {(
                    [
                      ["subtotal", "Subtotal"],
                      ["fees", "Shipping & fees"],
                      ["tax", "Tax"],
                      ["tip", "Tip"],
                      ["discount", "Savings"],
                      ["total", "Total"],
                    ] as const
                  ).map(([k, label]) => (
                    <FieldRow key={k} label={label} htmlFor={k} flag={flag(k)}>
                      <MoneyField id={k} value={v[k]} onChange={(x) => set(k, x)} strong={k === "total"} />
                    </FieldRow>
                  ))}
                </Group>

                <Group title="Payment and returns" id="g-more">
                  <FieldRow label="Paid with" htmlFor="pay">
                    <select id="pay" className={`${fieldInput} field`} value={v.paymentMethod} onChange={(e) => set("paymentMethod", e.target.value as SaveReceiptInput["paymentMethod"])}>
                      {Object.entries(PAYMENT).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </FieldRow>
                  {(v.paymentMethod === "card" || v.cardLast4) && (
                    <FieldRow label="Card ending" htmlFor="last4">
                      <input
                        id="last4"
                        className={`${fieldInput} tnum max-w-28`}
                        inputMode="numeric"
                        maxLength={4}
                        placeholder="1234"
                        value={v.cardLast4}
                        onChange={(e) => set("cardLast4", e.target.value.replace(/\D/g, "").slice(0, 4))}
                      />
                    </FieldRow>
                  )}
                  <FieldRow label="Return by" htmlFor="returnBy">
                    <input id="returnBy" type="date" className={`${fieldInput} max-w-48`} value={v.returnBy} onChange={(e) => set("returnBy", e.target.value)} />
                  </FieldRow>
                  <div className="px-4 py-2.5">
                    <label htmlFor="notes" className="mb-1.5 block text-body">
                      Notes
                    </label>
                    <textarea id="notes" rows={2} className={`${fieldInput} text-left`} value={v.notes} onChange={(e) => set("notes", e.target.value)} />
                  </div>
                </Group>
              </>
            ) : (
              <>
                <Group title="Details" id="g-details">
                  <Row label="Category" flag={flag("categoryId")}>
                    {category ? (
                      <span className="inline-flex items-center gap-2">
                        <CategoryIcon icon={category.icon} color={category.color} size="sm" />
                        {category.name}
                      </span>
                    ) : (
                      "None"
                    )}
                  </Row>
                  <ForRow split={split} me={me} called={called} options={options} whole={wholeGroup(split, currentUserId)} onOpen={editable && !split.fixed && status !== "processing" && total !== null ? () => setSplitSheet((s) => ({ key: s.key + 1, open: true })) : undefined} />
                  {split.payerKnown && <Row label="Paid by">{called(split.payer)}</Row>}
                  <Row label="Tax deductible">{v.taxType ? (TAX_TYPES[v.taxType as keyof typeof TAX_TYPES]?.label ?? v.taxType) : "No"}</Row>
                  {(v.paymentMethod || v.cardLast4) && (
                    <Row label="Paid with">
                      {cards[v.cardLast4] ?? PAYMENT[v.paymentMethod] ?? v.paymentMethod}
                      {v.cardLast4 && <span className="tnum"> ···· {v.cardLast4}</span>}
                    </Row>
                  )}
                  {v.returnBy && <Row label="Return by">{formatDate(v.returnBy)}</Row>}
                </Group>

                <Group title="Amounts" id="g-amounts">
                  {(
                    [
                      ["subtotal", "Subtotal"],
                      ["fees", "Shipping & fees"],
                      ["tax", "Tax"],
                      ["tip", "Tip"],
                      ["discount", "Savings"],
                    ] as const
                  ).map(([k, label]) =>
                    v[k] ? (
                      <Row key={k} label={label} flag={flag(k)}>
                        <span className="tnum">{money(cents(v[k]))}</span>
                      </Row>
                    ) : null,
                  )}
                  <Row label={<span className="font-semibold">Total</span>} flag={flag("total")}>
                    <span className="tnum font-semibold text-ink">{money(total)}</span>
                  </Row>
                </Group>

                {v.notes && (
                  <Group title="Notes" id="g-notes">
                    <p className="px-4 py-3 text-body whitespace-pre-line">{v.notes}</p>
                  </Group>
                )}
              </>
            )}

            <Group
              title={
                <span className="flex items-center gap-1.5">
                  Items{flag("items") && <span className="sr-only"> (check these)</span>}
                </span>
              }
              id="g-items"
              note={
                v.items.length > 0 && (
                  <span className={`tnum ${itemsOff ? "text-warn" : ""}`}>
                    {itemsOff && target !== null ? `Items add up to ${money(itemsSum)}, not ${money(target)}` : `Items add up to ${money(itemsSum)}`}
                  </span>
                )
              }
            >
              {v.items.length === 0 && !editing && <p className="px-4 py-3 text-body text-ink-3">No line items</p>}
              {v.items.map((it, i) => {
                // What it is comes first; how the store abbreviates it is only for finding it on the paper.
                const name = it.normalizedName || it.description || "Untitled item";
                const printed = name.toLowerCase() === it.description.toLowerCase() ? "" : it.description;
                const content = (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-body">{name}</span>
                      {it.id && returned.includes(it.id) && <span className="block text-footnote text-ink-2">Returned</span>}
                      {(it.quantity !== 1 || printed) && (
                        <span className="block truncate text-footnote text-ink-2">{[it.quantity !== 1 && `Qty ${it.quantity}`, printed].filter(Boolean).join(" · ")}</span>
                      )}
                    </span>
                    <span className={`tnum shrink-0 text-body ${parseMoney(it.total) === null ? "text-bad" : "text-ink-2"}`}>{money(parseMoney(it.total))}</span>
                  </>
                );
                return editing ? (
                  <button
                    key={i}
                    type="button"
                    onClick={() => openItem(i)}
                    className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left hover:bg-surface-2 active:bg-surface-2"
                    aria-label={`Edit ${name}, ${money(parseMoney(it.total))}`}
                  >
                    {content}
                    <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
                  </button>
                ) : it.id && histories[it.id] ? (
                  <Link key={i} href={`/items/${histories[it.id]}`} data-nav="forward" className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-surface-2 active:bg-surface-2">
                    {content}
                    <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
                    <span className="sr-only">Price history</span>
                  </Link>
                ) : (
                  <div key={i} className="flex min-h-12 items-center gap-3 px-4 py-2">
                    {content}
                  </div>
                );
              })}
              {editing && (
                <button type="button" onClick={() => openItem(null)} className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-body text-accent hover:bg-surface-2">
                  <Plus size={20} aria-hidden /> Add item
                </button>
              )}
            </Group>

            {error && (
              <p className="rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad" role="alert">
                {error}
              </p>
            )}

            {editing && needsReview && (
              <div className="space-y-2">
                <button type="button" className="btn-primary w-full" onClick={() => save(true)} disabled={busy || invalid}>
                  {filing ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Check size={18} aria-hidden />} Looks right, file it
                </button>
                <p className="px-4 text-center text-footnote text-ink-2">Done saves your changes and keeps it in the list to check.</p>
              </div>
            )}

            {!editing && children}

            {/* Last on the screen, as in iOS: the delete sits below everything there is to read. */}
            {!editing && editable && status !== "processing" && (
              <Group>
                <button type="button" onClick={() => setConfirm("reread")} className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-body text-accent hover:bg-surface-2">
                  <Sparkles size={19} aria-hidden /> Read the photo again
                </button>
                {status !== "filed" && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        // It opens there; only a problem comes back here.
                        const r = await turnIntoReturn(initial.id);
                        if (r && !r.ok) setError(r.error);
                      })
                    }
                    className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-body text-accent hover:bg-surface-2"
                  >
                    <RotateCcw size={19} aria-hidden /> It’s about a return
                  </button>
                )}
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const err = await deleteFromPage(initial.id, initial.merchantName);
                      if (err) setError(err);
                    })
                  }
                  className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-body text-bad hover:bg-bad-soft"
                >
                  <Trash2 size={19} aria-hidden /> Delete receipt
                </button>
              </Group>
            )}
          </div>
        </div>
      </PageBody>

      {splitSheet.key > 0 && total !== null && (
        <SplitSheet
          key={`split-${splitSheet.key}`}
          open={splitSheet.open}
          onClose={() => setSplitSheet((s) => ({ ...s, open: false }))}
          receiptId={initial.id}
          total={cents(initial.total) ?? total}
          split={split}
          items={splitItems}
          isPrivate={initial.visibility === "private"}
          me={currentUserId}
        />
      )}

      <ItemSheet
        key={itemSheet.key}
        open={itemSheet.open}
        isNew={itemSheet.index === null}
        item={sheetItem}
        categories={categories}
        onClose={() => setItemSheet((s) => ({ ...s, open: false }))}
        onSave={(item) => {
          setV((s) => ({ ...s, items: itemSheet.index === null ? [...s.items, item] : s.items.map((x, j) => (j === itemSheet.index ? item : x)) }));
          setItemSheet((s) => ({ ...s, open: false }));
        }}
        onRemove={() => {
          setV((s) => ({ ...s, items: s.items.filter((_, j) => j !== itemSheet.index) }));
          setItemSheet((s) => ({ ...s, open: false }));
        }}
      />

      <Sheet
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm === "reread" ? "Read it again?" : "Discard your changes?"}
        description={
          confirm === "reread" ? "We read the photo again and replace what's here, including your edits." : "What you changed on this receipt won't be saved."
        }
        footer={
          <div className="flex gap-2">
            <button type="button" className="btn-secondary flex-1" onClick={() => setConfirm(null)}>
              {confirm === "reread" ? "Cancel" : "Keep editing"}
            </button>
            {confirm === "reread" ? (
              <button
                type="button"
                className="btn-primary flex-1"
                onClick={() => {
                  setConfirm(null);
                  start(async () => {
                    const r = await rereadReceipt(initial.id);
                    if (!r.ok) setError(r.error);
                  });
                }}
              >
                <Sparkles size={17} aria-hidden /> Read again
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary flex-1 bg-bad"
                onClick={() => {
                  setConfirm(null);
                  setV(JSON.parse(baseline) as SaveReceiptInput);
                  setEditing(false);
                }}
              >
                Discard
              </button>
            )}
          </div>
        }
      >
        {null}
      </Sheet>
    </>
  );
}

/** Who it's for: a name, or everyone's share. Opens the sheet that changes it. */
function ForRow({ split, me, called, options, whole, onOpen }: { split: SplitView; me: Who; called: (who: Who) => string; options: Choice[]; /** It's for all of a group, or everyone. */ whole?: Choice; onOpen?: () => void }) {
  if (split.people.length === 0) return null;
  // People who pay together owe each other nothing, so there's nothing to add up. Everyone's share does matter.
  const several = split.people.length > 1 && whole?.kind !== "together";
  /** Who covers it, under the name. */
  const covering = (who: Who) => {
    const cover = coversOn([who], split.everyone, me, null, split.people)[0];
    return cover && <span className="block text-footnote text-ink-2">{coverText(cover, options, me, true)}</span>;
  };
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="flex shrink-0 items-center gap-1.5 text-body">
          For
          {split.off && <CheckFlag />}
        </span>
        {(!several || whole) && (
          <span className="ml-auto min-w-0 text-right text-body text-ink-2">
            {whole?.label ?? (split.people[0] ? called(split.people[0].who) : "—")}
            {!several && split.people[0] && covering(split.people[0].who)}
          </span>
        )}
        {several && (
          <span className="flex w-full flex-col gap-1.5">
            {split.shares.map((s) => {
              const p = split.everyone.find((x) => x.who === s.who);
              return (
                <span key={s.who} className="flex items-center gap-2 text-callout text-ink-2">
                  <Avatar name={p?.name ?? "?"} color={p?.color ?? "#64748b"} size={22} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{called(s.who)}</span>
                    {covering(s.who)}
                  </span>
                  <span className="tnum">{money(s.cents)}</span>
                </span>
              );
            })}
            {split.off && <span className="text-footnote text-warn">The receipt changed since it was split. Check who owes what.</span>}
          </span>
        )}
      </span>
      {onOpen && <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />}
    </>
  );
  const row = "flex min-h-12 w-full items-center gap-2 px-4 py-2.5 text-left";
  return onOpen ? (
    <button type="button" aria-haspopup="dialog" onClick={onOpen} className={`${row} hover:bg-surface-2 active:bg-surface-2`}>
      {body}
    </button>
  ) : (
    <div className={row}>{body}</div>
  );
}

function MoneyField({ id, value, onChange, strong }: { id: string; value: string; onChange: (v: string) => void; strong?: boolean }) {
  const bad = value !== "" && parseMoney(value) === null;
  return (
    <span className="relative block w-full max-w-40">
      <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" aria-hidden>
        $
      </span>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        placeholder="0.00"
        className={`${fieldInput} tnum pl-6 ${strong ? "font-semibold" : ""}`}
        value={value}
        aria-invalid={bad || undefined}
        onChange={(e) => onChange(e.target.value)}
      />
    </span>
  );
}
