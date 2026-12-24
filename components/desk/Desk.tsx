"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { findRows } from "@/app/(app)/receipts/actions";
import { ReceiptListItem } from "@/components/ReceiptListItem";
import { SearchInput } from "@/components/SearchInput";
import { toast } from "@/components/Toaster";
import { noticeStale } from "@/lib/client/version";
import type { ReceiptRow } from "@/lib/receipts/queries";

/** Room for the list beside the open receipt: the `desk` breakpoint in globals.css. */
const WIDE = "(min-width: 88rem)";

interface DeskList {
  rows: ReceiptRow[];
  /** The same list as a page. */
  href: string;
  /** There are more than these. */
  more: boolean;
  q: string;
}

interface Desk {
  list: DeskList | null;
  show: (list: DeskList) => void;
  /** The open receipt was changed: its row says so too. */
  update: (id: string, changes: Partial<ReceiptRow>) => void;
  /** Something in the open receipt isn't saved: other rows wait. */
  setUnsaved: (on: boolean) => void;
  isUnsaved: () => boolean;
}

const Context = createContext<Desk | null>(null);
export const useDesk = () => useContext(Context);

/** Remembers the list someone opened a receipt from, for as long as the app is open. */
export function DeskProvider({ children }: { children: React.ReactNode }) {
  const [list, setList] = useState<DeskList | null>(null);
  const unsaved = useRef(false);
  const update = useCallback(
    (id: string, changes: Partial<ReceiptRow>) =>
      setList((l) => {
        const had = l?.rows.find((r) => r.id === id);
        if (!l || !had || Object.entries(changes).every(([k, v]) => had[k as keyof ReceiptRow] === v)) return l;
        return { ...l, rows: l.rows.map((r) => (r === had ? { ...r, ...changes } : r)) };
      }),
    [],
  );
  const setUnsaved = useCallback((on: boolean) => void (unsaved.current = on), []);
  const isUnsaved = useCallback(() => unsaved.current, []);
  const value = useMemo<Desk>(() => ({ list, show: setList, update, setUnsaved, isUnsaved }), [list, update, setUnsaved, isUnsaved]);
  return <Context value={value}>{children}</Context>;
}

/** On the receipts page: what's on it is what stands beside a receipt opened from it. */
export function DeskSource({ rows, href, more, q }: DeskList) {
  const show = useDesk()?.show;
  useEffect(() => show?.({ rows, href, more, q }), [show, rows, href, more, q]);
  return null;
}

const wide = {
  watch: (cb: () => void) => {
    const mq = matchMedia(WIDE);
    mq.addEventListener("change", cb);
    return () => mq.removeEventListener("change", cb);
  },
  now: () => matchMedia(WIDE).matches,
};

/** Up and down through a list's rows. From the first one, up goes to `before`. */
export function moveThroughRows(e: React.KeyboardEvent<HTMLElement>, before?: HTMLElement | null): HTMLAnchorElement | null {
  if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return null;
  const rows = [...e.currentTarget.querySelectorAll<HTMLAnchorElement>("a[data-row]")];
  const at = rows.indexOf((document.activeElement as HTMLElement | null)?.closest<HTMLAnchorElement>("a[data-row]") ?? (null as never));
  if (at === -1) return null;
  e.preventDefault();
  if (e.key === "ArrowUp" && at === 0) before?.focus();
  const to = rows[at + (e.key === "ArrowDown" ? 1 : -1)];
  if (!to) return null;
  to.focus({ preventScroll: true });
  to.scrollIntoView({ block: "nearest" });
  return to;
}

/** The receipts, beside the one that's open, on a wide screen. */
export function DeskColumn() {
  const id = /^\/receipts\/([0-9a-f]{8}-[0-9a-f-]{27})$/.exec(usePathname())?.[1];
  const roomy = useSyncExternalStore(wide.watch, wide.now, () => false);
  return id && roomy ? <Column id={id} /> : null;
}

function Column({ id }: { id: string }) {
  const router = useRouter();
  const { list, show, isUnsaved } = useDesk()!;
  const [q, setQ] = useState(list?.q ?? "");
  const [busy, setBusy] = useState(false);
  const [today] = useState(() => new Date().toLocaleDateString("en-CA"));
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const opening = useRef<ReturnType<typeof setTimeout>>(undefined);
  const searching = useRef<ReturnType<typeof setTimeout>>(undefined);
  const asked = useRef(0);
  useEffect(
    () => () => {
      clearTimeout(opening.current);
      clearTimeout(searching.current);
    },
    [],
  );

  const load = useCallback(
    async (text: string) => {
      const mine = ++asked.current;
      setBusy(true);
      const found = await findRows(text).catch(noticeStale);
      if (mine !== asked.current) return; // They've typed on since.
      setBusy(false);
      if (found) show({ ...found, q: text, href: text ? `/receipts?q=${encodeURIComponent(text)}` : "/receipts" });
    },
    [show],
  );
  // Opened by its address, not from a list.
  const none = list === null;
  useEffect(() => {
    if (none) void Promise.resolve().then(() => load(""));
  }, [none, load]);

  // The row they came from, in the middle, ready for the arrow keys.
  const ready = Boolean(list);
  useEffect(() => {
    if (!ready) return;
    const row = box.current?.querySelector<HTMLAnchorElement>("a[data-row][aria-current]");
    row?.scrollIntoView({ block: "center" });
    if (document.activeElement === document.body || document.activeElement?.id === "main") row?.focus({ preventScroll: true });
  }, [ready]);

  const mayLeave = () => {
    if (!isUnsaved()) return true;
    toast({ message: "Save or cancel your changes first", quiet: true });
    delete document.documentElement.dataset.navTo; // They're not going anywhere (AppShell).
    return false;
  };

  return (
    <aside
      ref={box}
      data-app-nav
      aria-label="Receipts"
      style={{ viewTransitionName: "desk" }}
      className="sticky top-0 flex h-dvh w-[22rem] shrink-0 flex-col border-r border-line bg-surface"
      onKeyDown={(e) => {
        const input = field.current?.querySelector("input") ?? null;
        if (e.target === input && e.key === "ArrowDown") {
          e.preventDefault();
          return box.current?.querySelector<HTMLAnchorElement>("a[data-row]")?.focus();
        }
        const to = moveThroughRows(e, input);
        if (!to) return;
        // Held down, it passes by them without opening each one.
        clearTimeout(opening.current);
        opening.current = setTimeout(() => {
          if (!mayLeave()) return;
          document.documentElement.dataset.nav = "tab";
          document.documentElement.dataset.navTo = to.pathname;
          router.replace(to.pathname + to.search);
        }, 160);
      }}
    >
      <div className="space-y-2.5 border-b border-line px-3 pt-5 pb-3">
        <Link href={list?.href ?? "/receipts"} data-nav="back" className="block px-1 text-headline">
          Receipts
        </Link>
        <div ref={field}>
          <SearchInput
            value={q}
            busy={busy}
            label="Search receipts"
            placeholder="Search stores, items, notes"
            shortcut
            onChange={(text) => {
              setQ(text);
              clearTimeout(searching.current);
              searching.current = setTimeout(() => void load(text.trim()), text ? 220 : 0);
            }}
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4">
        {!list ? (
          <Loader2 size={20} className="mx-auto mt-10 animate-spin text-ink-3" aria-label="Loading receipts" />
        ) : list.rows.length === 0 ? (
          <p className="px-4 py-10 text-center text-callout text-ink-2">No receipts match.</p>
        ) : (
          <ul className="divide-y divide-line">
            {list.rows.map((r) => (
              <li key={r.id}>
                <ReceiptListItem r={r} today={today} beside current={r.id === id} onNavigate={(e) => !mayLeave() && e.preventDefault()} />
              </li>
            ))}
          </ul>
        )}
        {list?.more && (
          <Link href={list.href} data-nav="back" className="block px-4 py-4 text-center text-callout font-medium text-accent">
            All of them
          </Link>
        )}
      </div>
    </aside>
  );
}
