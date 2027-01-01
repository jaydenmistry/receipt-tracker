"use client";

import {
  BarChart3,
  Camera,
  ClipboardCheck,
  CreditCard,
  HandCoins,
  Home,
  type LucideIcon,
  Menu,
  PiggyBank,
  Receipt,
  RotateCcw,
  Settings,
  ShieldCheck,
  Store,
  Landmark,
  Download,
} from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, ViewTransition } from "react";
import { AutoUpdate } from "@/components/AutoUpdate";
import { CaptureProvider, useCapture } from "@/components/capture/Capture";
import { DeskColumn, DeskProvider } from "@/components/desk/Desk";
import { MotionProvider } from "@/components/MotionProvider";
import { PullToRefresh } from "@/components/PullToRefresh";
import { Toaster } from "@/components/Toaster";
import { Tour } from "@/components/Tour";
import { Trouble } from "@/components/Trouble";
import { ignoreRelease, SLOP } from "@/lib/client/gesture";
import { buzz } from "@/lib/client/haptics";
import { searchField, wantSearch } from "@/lib/client/search-key";
import { initial } from "@/lib/format";
import { navDirection } from "@/lib/nav-direction";
import { entryFor, tabFor } from "@/lib/nav-tabs";
import type { PersonOption } from "@/lib/split";
import type { Who } from "@/lib/split/shares";

export interface ShellUser {
  id: string;
  name: string;
  role: "admin" | "member" | "viewer";
  color: string;
}

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
}

/** What adding a receipt takes, from any page. */
interface Adding {
  people: PersonOption[];
  /** Who usually covers this person's things. */
  cover: Who[] | null;
  maxMb: number;
  forwardTo: string | null;
}

export function AppShell({ user, reviewCount, tour, adding, children }: { user: ShellUser; reviewCount: number; tour: boolean; adding: Adding; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const canEdit = user.role !== "viewer";
  // The tab the tour is talking about.
  const [pointed, setPointed] = useState<string | null>(null);
  // A tab that was tapped and whose page isn't here yet. It lights up at once,
  // and after a moment an outline of its page takes the old one's place.
  const [going, setGoing] = useState<string | null>(null);
  const report = useCallback((href: string, pending: boolean) => setGoing((g) => (pending ? href : g === href ? null : g)), []);
  // Somewhere they tapped with no connection. Following the link would swap the
  // whole app for the browser's error page; this keeps the tabs around it.
  const [stuck, setStuck] = useState<{ to: string; from: string } | null>(null);
  const offline = stuck?.from === pathname ? stuck.to : null;
  const at = going ?? offline?.split("?")[0] ?? pathname;

  // The sidebar: what's used day to day, then the records behind it.
  const everyday: NavItem[] = [
    { href: "/", label: "Home", icon: Home },
    { href: "/receipts", label: "Receipts", icon: Receipt },
    { href: "/review", label: "To check", icon: ClipboardCheck, badge: reviewCount },
    { href: "/payback", label: "Paying back", icon: HandCoins },
    { href: "/budgets", label: "Budgets", icon: PiggyBank },
    { href: "/returns", label: "Returns", icon: RotateCcw },
    { href: "/warranties", label: "Warranties", icon: ShieldCheck },
  ];
  const records: NavItem[] = [
    { href: "/insights", label: "Insights", icon: BarChart3 },
    { href: "/stores", label: "Stores", icon: Store },
    { href: "/bank", label: "Bank charges", icon: CreditCard },
    { href: "/taxes", label: "Taxes", icon: Landmark },
    { href: "/exports", label: "Exports", icon: Download },
  ];
  const settings: NavItem = { href: "/settings", label: "Settings", icon: Settings };
  const sidebar = [...everyday, ...records, settings];

  // Phone tab bar: four destinations around the camera.
  const tabs: NavItem[] = [
    { href: "/", label: "Home", icon: Home },
    { href: "/receipts", label: "Receipts", icon: Receipt, badge: reviewCount },
    { href: "/payback", label: "Paying back", icon: HandCoins },
    { href: "/more", label: "More", icon: Menu },
  ];
  const lit = tabFor(at);
  const entry = entryFor(at, sidebar.map((x) => x.href));
  /** "page" for the page itself, "true" for something it's under. */
  const current = (on: boolean, href: string) => (!on ? undefined : at === href ? ("page" as const) : ("true" as const));

  // Page transitions slide forward when drilling in and back when returning.
  // Tabs switch at once, as on iOS. The direction is decided from the link
  // clicked and read by the ::view-transition CSS in globals.css.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || a.target || a.hasAttribute("download")) return;
      const to = new URL(a.href, location.href);
      if (to.origin !== location.origin) return;
      // The Add page has an offline copy of its own (public/sw.js).
      if (!navigator.onLine && to.pathname !== "/scan") {
        e.preventDefault();
        return setStuck(to.pathname === location.pathname ? null : { to: to.pathname + to.search, from: location.pathname });
      }
      const root = document.documentElement;
      root.dataset.nav = navDirection(location.pathname, to.pathname, { hint: a.dataset.nav, fromNav: !!a.closest("[data-app-nav]") });
      root.dataset.navTo = to.pathname;
    };
    document.addEventListener("click", onClick, true);
    // For a tab switch, look like a browser without view transitions, so React
    // swaps the page in directly. Giving <ViewTransition> the class "none"
    // isn't enough: React still has the browser snapshot the whole page (long,
    // with blurred bars) first, which stutters on phones.
    const native = document.startViewTransition;
    if (native)
      Object.defineProperty(document, "startViewTransition", {
        configurable: true,
        get: () => (document.documentElement.dataset.nav === "tab" ? undefined : native),
      });
    return () => {
      document.removeEventListener("click", onClick, true);
      Reflect.deleteProperty(document, "startViewTransition"); // back to the prototype's own
    };
  }, []);
  useEffect(() => {
    // Once the tagged navigation has arrived and its transition has played,
    // forget the direction, so a later navigation started by code (after
    // saving, say) only cross-fades. A newer click re-tags and is left alone.
    const root = document.documentElement;
    if (root.dataset.navTo !== pathname) return;
    const t = setTimeout(() => {
      if (root.dataset.navTo !== pathname) return;
      delete root.dataset.nav;
      delete root.dataset.navTo;
    }, 600);
    return () => clearTimeout(t);
  }, [pathname]);

  // "/" to search, as people who use a keyboard expect.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (e.target instanceof HTMLElement && e.target.matches("input, textarea, select, [contenteditable=true]")) return;
      e.preventDefault();
      const field = searchField();
      if (field) {
        field.focus();
        return field.select();
      }
      wantSearch();
      router.push("/receipts");
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [router]);

  const frame = (
    <div className="min-h-dvh lg:flex">
      <a href="#main" className="sr-only rounded-xl bg-accent px-4 py-3 text-callout font-medium text-accent-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60]">
        Skip to the page
      </a>
      {/* Desktop sidebar */}
      <aside
        data-app-nav
        style={{ viewTransitionName: "sidebar" }}
        className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-line bg-surface px-3 py-5 lg:flex"
      >
        <Link href="/" className="mb-6 flex items-center gap-2.5 px-3">
          <img src="/icons/icon-192.png" alt="" width={32} height={32} className="rounded-lg" />
          <span className="text-lg font-semibold tracking-tight">Receipts</span>
        </Link>
        {canEdit && (
          <Link href="/scan" className="btn-primary mx-1 mb-5">
            <Camera className="size-5" />
            Add receipt
          </Link>
        )}
        <nav aria-label="Sections" className="-mx-1 flex-1 space-y-0.5 overflow-y-auto px-1">
          {everyday.map((x) => (
            <SideLink key={x.href} item={x} current={current(entry === x.href, x.href)} report={report} />
          ))}
          <p className="px-3 pt-4 pb-1 text-footnote font-semibold text-ink-3">Records</p>
          {records.map((x) => (
            <SideLink key={x.href} item={x} current={current(entry === x.href, x.href)} report={report} />
          ))}
          <div className="pt-3">
            <SideLink item={settings} current={current(entry === "/settings", "/settings")} report={report} />
          </div>
        </nav>
        <Link href="/settings/account" className="mt-4 flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-surface-2">
          <span
            className="flex size-8 items-center justify-center rounded-full text-body font-semibold text-white"
            style={{ background: user.color }}
          >
            {initial(user.name)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-callout font-medium">{user.name}</span>
            <span className="block text-footnote capitalize text-ink-3">{user.role}</span>
          </span>
        </Link>
      </aside>

      <DeskColumn />

      <main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
        {offline !== null && (
          <div className="pb-28 lg:pb-10">
            <Trouble retry={() => (navigator.onLine ? router.push(offline) : undefined)} />
          </div>
        )}
        <div hidden={offline !== null}>
          <PullToRefresh>
            <ViewTransition key={pathname} enter="page" exit="page" default="none">
              {/* As tall as the screen and not see-through. iPhones sometimes don't play the old page's part of a transition: it stands still until the end, so the new page has to have covered it by then. */}
              <div className="min-h-dvh bg-bg pb-28 lg:pb-10">{children}</div>
            </ViewTransition>
          </PullToRefresh>
        </div>
      </main>

      {/* Phone tab bar: translucent, content scrolls under it */}
      <nav
        data-app-nav
        aria-label="Main"
        style={{ viewTransitionName: "tab-bar" }}
        className="material fixed inset-x-0 bottom-0 z-40 pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_0_var(--hairline)] lg:hidden"
      >
        {/* Five have to fit side by side, so the bar grows only a little with bigger text. */}
        <div className="mx-auto grid h-[min(3.5rem,64px)] max-w-md grid-cols-5">
          {tabs.slice(0, 2).map((t) => (
            <TabLink key={t.href} item={t} current={current(lit === t.href, t.href)} report={report} pointed={pointed === t.href} />
          ))}
          {canEdit ? (
            <AddTab current={current(lit === "/scan", "/scan")} pointed={pointed === "/scan"} />
          ) : (
            <TabLink item={{ href: "/insights", label: "Insights", icon: BarChart3 }} current={current(at === "/insights", "/insights")} report={report} />
          )}
          {tabs.slice(2).map((t) => (
            <TabLink key={t.href} item={t} current={current(lit === t.href, t.href)} report={report} pointed={pointed === t.href} />
          ))}
        </div>
      </nav>
      {going !== null && going !== pathname && <Outline title={TITLES[going] ?? sidebar.find((x) => x.href === going)?.label ?? ""} />}
      <Toaster />
      <AutoUpdate />
      {tour && <Tour canEdit={canEdit} onPoint={setPointed} />}
    </div>
  );
  return (
    <MotionProvider>
      <DeskProvider>
        {canEdit ? (
          <CaptureProvider userId={user.id} {...adding} onGoing={report}>
            {frame}
          </CaptureProvider>
        ) : (
          frame
        )}
      </DeskProvider>
    </MotionProvider>
  );
}

/** Opens the phone's camera, from any page. Held down, it offers the other ways to add one. */
function AddTab({ current, pointed }: { current: "page" | "true" | undefined; pointed: boolean }) {
  const { takePhoto, chooseFiles, openMenu } = useCapture();
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const letGo = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };
  useEffect(() => letGo, []);
  return (
    <button
      type="button"
      aria-label="Add a receipt"
      aria-current={current}
      className="pressable flex flex-col items-center justify-end gap-0.5 pb-[min(0.375rem,7px)] text-[min(0.6875rem,12px)] font-medium text-accent select-none [-webkit-touch-callout:none]"
      onPointerDown={(e) => {
        letGo();
        hold.current = {
          x: e.clientX,
          y: e.clientY,
          timer: setTimeout(() => {
            ignoreRelease();
            buzz("tick");
            openMenu();
          }, 450),
        };
      }}
      onPointerMove={(e) => hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > SLOP && letGo()}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onPointerLeave={letGo}
      onContextMenu={(e) => e.preventDefault()}
      // A computer has no camera to open, only files to pick.
      onClick={() => (matchMedia("(pointer: coarse)").matches ? takePhoto() : chooseFiles())}
    >
      <span className={`flex h-[min(2rem,37px)] w-[min(3rem,56px)] items-center justify-center rounded-full bg-accent text-accent-ink shadow-[var(--shadow-float)] ${pointed ? POINTED : ""}`}>
        <Camera className="size-[min(1.25rem,24px)]" aria-hidden />
      </span>
      Add
    </button>
  );
}

/** Pages whose title isn't what their tab says. */
const TITLES: Record<string, string> = { "/scan": "Add receipt", "/more": "More" };

/** Inside a tab's link: tells the shell it was tapped and its page isn't here yet. */
function Going({ href, report }: { href: string; report: (href: string, pending: boolean) => void }) {
  const { pending } = useLinkStatus();
  useEffect(() => {
    report(href, pending);
  }, [href, pending, report]);
  return null;
}

/** The page someone is waiting for, in outline, over the one they left. Fades in only once it's clear there's a wait (globals.css). */
function Outline({ title }: { title: string }) {
  return (
    <div role="status" className="outline-page fixed inset-0 z-[35] overflow-hidden bg-bg lg:left-64">
      <div className="mx-auto max-w-5xl px-4 pt-[calc(env(safe-area-inset-top)+1.25rem)] sm:px-6 lg:pt-10">
        <p className="text-large-title tracking-[-0.022em]">
          {title}
          <span className="sr-only"> is loading</span>
        </p>
        <div aria-hidden className="mt-6 animate-pulse space-y-4">
          <div className="h-11 rounded-xl bg-surface-2" />
          <div className="card divide-y divide-line">
            {[60, 45, 70, 50, 65, 40].map((w) => (
              <div key={w} className="flex items-center gap-3 px-4 py-3">
                <span className="size-11 shrink-0 rounded-xl bg-surface-2" />
                <span className="flex-1 space-y-2">
                  <span className="block h-3.5 rounded-full bg-surface-2" style={{ width: `${w}%` }} />
                  <span className="block h-3 w-1/3 rounded-full bg-surface-2" />
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** A ring around what the tour is pointing at. */
const POINTED = "ring-4 ring-accent/35";

function TabLink({ item, current, report, pointed = false }: { item: NavItem; current: "page" | "true" | undefined; report: (href: string, pending: boolean) => void; pointed?: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={current}
      className={`pressable relative flex flex-col items-center justify-end gap-[min(0.25rem,4px)] pb-[min(0.375rem,7px)] text-[min(0.6875rem,12px)] font-medium whitespace-nowrap ${current ? "text-accent" : "text-ink-3"} ${pointed ? `rounded-2xl ${POINTED} ring-inset` : ""}`}
    >
      <Going href={item.href} report={report} />
      <item.icon className="size-[min(1.5rem,28px)]" strokeWidth={current ? 2.25 : 1.75} aria-hidden />
      {item.label}
      {item.badge ? (
        <span className="absolute top-[min(0.375rem,6px)] left-1/2 ml-2.5 min-w-[16px] rounded-full bg-warn px-1 text-center text-[10px] leading-[16px] font-semibold text-surface tnum">
          {item.badge}
          <span className="sr-only"> to check</span>
        </span>
      ) : null}
    </Link>
  );
}

function SideLink({ item, current, report }: { item: NavItem; current: "page" | "true" | undefined; report: (href: string, pending: boolean) => void }) {
  return (
    <Link
      href={item.href}
      aria-current={current}
      className={`flex min-h-10 items-center gap-3 rounded-xl px-3 text-callout transition-colors ${current ? "bg-accent-soft font-medium text-accent" : "text-ink-2 hover:bg-surface-2 hover:text-ink"}`}
    >
      <Going href={item.href} report={report} />
      <item.icon className="size-[18px]" aria-hidden />
      <span className="flex-1">{item.label}</span>
      {item.badge ? (
        <span className="chip tnum bg-warn-soft text-warn">
          {item.badge}
          <span className="sr-only"> to check</span>
        </span>
      ) : null}
    </Link>
  );
}
