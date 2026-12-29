"use client";

import { Check, Copy, Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Group, Row } from "@/components/Grouped";
import { toast } from "@/components/Toaster";
import { SHORTCUT_FILE, SHORTCUT_NAME } from "@/lib/shortcut/link";
import { newLink, turnOff } from "./actions";

function Step({ n, title, text, children }: { n: number; title: string; text: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className="flex gap-3 px-4 py-4">
      <span className="tnum flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-callout font-semibold text-accent" aria-hidden>
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <h3 className="pt-0.5 text-body font-medium">{title}</h3>
          <p className="mt-0.5 text-callout text-ink-2">{text}</p>
        </div>
        {children}
      </div>
    </li>
  );
}

export function ShortcutSetup({ hasLink, install, host }: { hasLink: boolean; install: string; /** Where the iPhone says it's sending things. */ host: string }) {
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const make = () =>
    start(async () => {
      setError(null);
      setCopied(false);
      const r = await newLink();
      if (r.ok) setLink(r.link);
      else setError(r.error);
    });

  return (
    <Group title="Set it up" id="g-setup">
      <ol className="divide-y divide-line">
        <Step n={1} title="Copy your private link" text="Whoever has it can add receipts as you, but can’t see any.">
          {link ? (
            <>
              <div className="flex gap-2">
                <input readOnly className="input min-w-0 flex-1 font-mono text-caption" value={link} aria-label="Your private link" onFocus={(e) => e.target.select()} />
                <button
                  type="button"
                  className="btn-primary shrink-0"
                  onClick={async () => {
                    await navigator.clipboard.writeText(link);
                    setCopied(true);
                  }}
                >
                  {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <p className="text-footnote text-ink-2">It’s only shown now. You can make a new one any time.</p>
            </>
          ) : (
            <>
              {hasLink && <p className="text-callout text-ink-2">You already have one. A new one replaces it, so the Shortcut on your iPhone has to be set up again.</p>}
              <button type="button" className={hasLink ? "btn-secondary" : "btn-primary"} disabled={pending} onClick={make}>
                {pending && <Loader2 size={16} className="animate-spin" aria-hidden />} {hasLink ? "Make a new link" : "Make my link"}
              </button>
            </>
          )}
          {error && (
            <p className="text-callout text-bad" role="alert">
              {error}
            </p>
          )}
        </Step>
        <Step n={2} title="Get the Shortcut" text="Apple’s Shortcuts app opens. Follow its steps, and paste the link when it asks.">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href={install} className={link ? "btn-primary" : "btn-secondary"}>
              Get the Shortcut
            </a>
            <a href={SHORTCUT_FILE} download={`${SHORTCUT_NAME}.shortcut`} className="hit text-callout text-accent">
              Nothing opens? Download it
            </a>
          </div>
        </Step>
        <Step
          n={3}
          title="Put it on the Action button"
          text={
            <>
              In your iPhone’s own Settings, tap Action Button, choose Shortcut, then {SHORTCUT_NAME}. No Action button? Add it to your Home Screen from the Shortcuts app.
            </>
          }
        />
      </ol>
      <p className="px-4 py-3 text-callout text-ink-2">The first time, your iPhone asks if it may send things to {host}. Tap Always Allow.</p>
    </Group>
  );
}

export function TurnOff({ lastUsed }: { lastUsed: string }) {
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <Row label="Last used">{lastUsed}</Row>
      {asking ? (
        <div className="space-y-3 px-4 py-3">
          <p className="text-callout">Your Shortcut stops working until you set it up again.</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary h-auto min-h-12 py-2" disabled={pending} onClick={() => setAsking(false)}>
              Keep it
            </button>
            <button
              type="button"
              className="btn-danger h-auto min-h-12 py-2"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await turnOff();
                  toast({ message: r.ok ? "Your link is turned off" : r.error });
                })
              }
            >
              {pending && <Loader2 size={17} className="animate-spin" aria-hidden />} Turn off
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="flex min-h-12 w-full items-center px-4 text-left text-body text-bad hover:bg-surface-2 active:bg-surface-2" onClick={() => setAsking(true)}>
          Turn it off
        </button>
      )}
    </>
  );
}
