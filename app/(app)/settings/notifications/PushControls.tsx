"use client";

import { BellOff, BellRing, Loader2, Send, Share, Smartphone, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { SwitchRow } from "@/components/Switch";
import type { PrefKey } from "@/lib/notify/messages";
import { removeDevice, sendTestNotification, setNotificationPref } from "./actions";

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type Support = "checking" | "ok" | "unsupported" | "ios-install";

function detectSupport(): Support {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (ios && !standalone) return "ios-install";
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window ? "ok" : "unsupported";
}

/** Turn push on or off for this browser, and send a test. */
export function ThisDevice({ publicKey }: { publicKey: string }) {
  const router = useRouter();
  const [support, setSupport] = useState<Support>("checking");
  const [subscribed, setSubscribed] = useState(false);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, startTest] = useTransition();

  useEffect(() => {
    void (async () => {
      const s = detectSupport();
      setSupport(s);
      if (s !== "ok") return;
      setDenied(Notification.permission === "denied");
      const reg = await navigator.serviceWorker.ready;
      setSubscribed(Boolean(await reg.pushManager.getSubscription()));
    })();
  }, []);

  async function enable() {
    setBusy(true);
    setNote(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setDenied(permission === "denied");
        setNote({ ok: false, text: "Notifications weren't allowed." });
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      const res = await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON() }) });
      if (!res.ok) {
        await sub.unsubscribe().catch(() => {});
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `Server said ${res.status}`);
      }
      setSubscribed(true);
      setNote({ ok: true, text: "Notifications are on for this device." });
      router.refresh();
    } catch (err) {
      setNote({ ok: false, text: `Couldn't turn notifications on: ${err instanceof Error ? err.message : "unknown error"}` });
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setNote(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setSubscribed(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (support === "checking") return <div className="h-16" />;
  if (support === "ios-install") {
    return (
      <div className="flex gap-3 rounded-xl bg-surface-2 p-3 text-callout">
        <Share size={18} className="mt-0.5 shrink-0 text-accent" />
        <p className="text-ink-2">
          On iPhone and iPad, notifications work once Receipts is on your Home Screen: tap <span className="font-medium text-ink">Share</span>, then{" "}
          <span className="font-medium text-ink">Add to Home Screen</span>, and open it from there.
        </p>
      </div>
    );
  }
  if (support === "unsupported") return <p className="text-callout text-ink-2">This browser can&apos;t receive notifications.</p>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`flex size-10 items-center justify-center rounded-xl ${subscribed ? "bg-accent-soft text-accent" : "bg-surface-2 text-ink-3"}`}>
          {subscribed ? <BellRing size={20} /> : <BellOff size={20} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-callout font-medium">{subscribed ? "On for this device" : "Off for this device"}</p>
          <p className="text-footnote text-ink-2">{denied ? "Blocked in this browser's site settings. Allow notifications there, then try again." : "Each phone or computer is turned on separately."}</p>
        </div>
        {subscribed ? (
          <div className="flex gap-2">
            <button type="button" className="btn-secondary min-h-10 text-callout" disabled={testing} onClick={() => startTest(async () => setNote(await sendTestNotification().then((r) => ({ ok: r.ok, text: r.message }))))}>
              {testing ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Test
            </button>
            <button type="button" className="btn-ghost min-h-10 text-callout" disabled={busy} onClick={disable}>
              Turn off
            </button>
          </div>
        ) : (
          <button type="button" className="btn-primary min-h-10 text-callout" disabled={busy || denied} onClick={enable}>
            {busy && <Loader2 size={16} className="animate-spin" />} Turn on
          </button>
        )}
      </div>
      {note && <p className={`text-callout ${note.ok ? "text-good" : "text-bad"}`}>{note.text}</p>}
    </div>
  );
}

export function PrefSwitches({ rows }: { rows: { key: PrefKey; label: string; description: string; checked: boolean }[] }) {
  return (
    <div className="divide-y divide-line">
      {rows.map((r) => (
        <SwitchRow key={r.key} label={r.label} description={r.description} checked={r.checked} onChange={(v) => setNotificationPref(r.key, v)} />
      ))}
    </div>
  );
}

export function DeviceRow({ id, label, detail }: { id: string; label: string; detail: string }) {
  const [pending, start] = useTransition();
  return (
    <li className="flex items-center gap-3 py-2.5">
      <Smartphone size={18} className="shrink-0 text-ink-3" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-callout">{label}</p>
        <p className="text-footnote text-ink-3">{detail}</p>
      </div>
      <button type="button" className="btn-ghost size-9 min-h-9 p-0 text-ink-3 hover:text-bad" aria-label={`Remove ${label}`} disabled={pending} onClick={() => start(async () => void (await removeDevice(id)))}>
        {pending ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
      </button>
    </li>
  );
}
