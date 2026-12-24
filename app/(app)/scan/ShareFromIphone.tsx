"use client";

import { Check, Copy, SquareArrowOutUpRight } from "lucide-react";
import { useState } from "react";
import { Sheet } from "@/components/Sheet";

/**
 * iPhones don't let other apps share into a web app, so there a receipt goes
 * by email: by hand any time, or in one tap through a shortcut of one's own.
 */
export function ShareFromIphone({ address, email }: { address: string; /** Theirs: only mail from people we know is filed. */ email: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const step = "flex gap-3 px-4 py-3";
  const number = (n: number) => <span className="tnum flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-footnote font-semibold text-accent">{n}</span>;
  return (
    <>
      <button type="button" aria-haspopup="dialog" className="hit min-h-9 text-callout font-medium text-accent" onClick={() => setOpen(true)}>
        Share from other apps
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Share from other apps" description="On an iPhone, a receipt in another app gets here by email.">
        <div className="space-y-5 text-left">
          <div className="space-y-2">
            <p className="text-body">
              In the other app, tap <strong className="font-semibold">Share</strong>, then <strong className="font-semibold">Mail</strong>, and send it to
            </p>
            <button
              type="button"
              className="pressable flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl bg-surface-2 px-4 py-2 text-left"
              onClick={() =>
                navigator.clipboard?.writeText(address).then(
                  () => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  },
                  () => {},
                )
              }
            >
              <span className="min-w-0 text-body font-medium wrap-anywhere select-text">{address}</span>
              <span className="flex shrink-0 items-center gap-1 text-callout text-accent" aria-live="polite">
                {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} {copied ? "Copied" : "Copy"}
              </span>
            </button>
            <p className="text-footnote text-ink-2">Send it from {email}, so we know it’s yours.</p>
          </div>
          <div>
            <h3 className="pb-1.5 text-headline">Or make it one tap</h3>
            <p className="pb-3 text-callout text-ink-2">A shortcut puts Receipts in the share menu. You only set it up once.</p>
            <ol className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2 text-callout">
              <li className={step}>
                {number(1)}
                <span className="min-w-0 flex-1">
                  Copy the address above, then{" "}
                  <a href="shortcuts://create-shortcut" className="inline-flex items-center gap-1 font-medium text-accent">
                    start a new shortcut <SquareArrowOutUpRight size={14} aria-hidden />
                  </a>
                </span>
              </li>
              <li className={step}>
                {number(2)}
                <span className="min-w-0 flex-1">Search for “Send Email” and add it. Paste the address as the recipient.</span>
              </li>
              <li className={step}>
                {number(3)}
                <span className="min-w-0 flex-1">Open the options of that action and turn off “Show Compose Sheet”.</span>
              </li>
              <li className={step}>
                {number(4)}
                <span className="min-w-0 flex-1">Tap ⓘ and turn on “Show in Share Sheet”.</span>
              </li>
              <li className={step}>
                {number(5)}
                <span className="min-w-0 flex-1">Tap the name at the top and call it Receipts. From then on it’s Share, then Receipts.</span>
              </li>
            </ol>
          </div>
        </div>
      </Sheet>
    </>
  );
}
