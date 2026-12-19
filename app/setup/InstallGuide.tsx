"use client";

import { Check, CheckCircle2, Compass, Download, Ellipsis, EllipsisVertical, type LucideIcon, Menu, Share, SquarePlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { type Browser, INSTALL_STEPS, type StepIcon } from "@/lib/install-steps";

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
declare global {
  interface Window {
    rtInstall?: InstallEvent;
  }
}

const ICONS: Record<StepIcon, LucideIcon> = { dots: Ellipsis, "dots-vertical": EllipsisVertical, share: Share, menu: Menu, add: SquarePlus, check: Check, compass: Compass };

export function InstallGuide({ browser }: { browser: Browser }) {
  const router = useRouter();
  const [offer, setOffer] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    // Already open as the app: nothing to install, on to the code.
    if (matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone) return router.replace("/login?source=pwa");
    const take = () => setOffer(window.rtInstall ?? null);
    const done = () => setInstalled(true);
    take();
    addEventListener("rt-install", take);
    addEventListener("appinstalled", done);
    return () => {
      removeEventListener("rt-install", take);
      removeEventListener("appinstalled", done);
    };
  }, [router]);

  async function install() {
    if (!offer) return;
    await offer.prompt();
    // An offer works once: after No, the steps below still do it.
    if ((await offer.userChoice).outcome === "accepted") setInstalled(true);
    window.rtInstall = undefined;
    setOffer(null);
  }

  const icon = <img src="/icons/icon-192.png" alt="" width={72} height={72} className="rounded-[1.25rem] shadow-[var(--shadow-card)]" />;

  if (installed)
    return (
      <div className="my-auto flex flex-col items-center gap-4 text-center" role="status">
        <CheckCircle2 size={52} className="text-good" aria-hidden />
        <h1 className="text-large-title tracking-[-0.022em] text-balance">Now open it</h1>
        <p className="text-body text-ink-2">Go to your Home Screen and tap this icon. It can take a moment to appear.</p>
        {icon}
      </div>
    );

  if (browser === "desktop")
    return (
      <div className="my-auto space-y-4 text-center">
        <div className="flex justify-center">{icon}</div>
        <h1 className="text-large-title tracking-[-0.022em] text-balance">Open this on a phone</h1>
        <p className="text-body text-ink-2">This page puts Receipts on a phone’s Home Screen. On a computer, just sign in.</p>
        <Link href="/login" className="btn-primary h-12 w-full">
          Sign in
        </Link>
      </div>
    );

  const steps = INSTALL_STEPS[browser];
  return (
    <>
      {icon}
      <h1 className="mt-5 text-large-title tracking-[-0.022em] text-balance">{browser === "in-app" ? "Open this in your browser" : "Put Receipts on your Home Screen"}</h1>
      {offer && (
        <button type="button" className="btn-primary mt-6 h-14 w-full text-headline" onClick={install}>
          <Download size={20} aria-hidden /> Install
        </button>
      )}
      {offer && <p className="mt-6 text-callout text-ink-2">If that doesn’t work:</p>}
      <ol className={offer ? "mt-3 space-y-5" : "mt-7 space-y-6"}>
        {steps.map((s, i) => {
          const Icon = ICONS[s.icon];
          return (
            <li key={s.text} className="flex items-start gap-4">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                <Icon size={24} aria-hidden />
              </span>
              <span className="min-w-0 pt-0.5">
                <span className="block text-body font-medium">
                  {i + 1}. {s.text}
                </span>
                {s.hint && <span className="mt-0.5 block text-callout text-ink-2">{s.hint}</span>}
              </span>
            </li>
          );
        })}
      </ol>
      {browser !== "in-app" && <p className="mt-8 rounded-2xl bg-surface-2 px-4 py-3 text-body">Then close this and open Receipts from its new icon.</p>}
    </>
  );
}
