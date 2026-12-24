"use client";

import { Check, Fingerprint, KeyRound, Loader2, LogOut, Monitor, Moon, Plus, Sun, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { GoogleIcon } from "@/components/GoogleIcon";
import { Sheet } from "@/components/Sheet";
import { authClient } from "@/lib/client/auth-client";
import type { Appearance } from "@/lib/appearance";
import { deviceLabel } from "@/lib/device";
import { setAppearance, updateProfile } from "./actions";

function Note({ note }: { note: { ok: boolean; text: string } | null }) {
  if (!note) return null;
  return (
    <p role="status" className={`text-callout ${note.ok ? "text-good" : "text-bad"}`}>
      {note.text}
    </p>
  );
}

export function ProfileForm({ name: initialName, color: initialColor, colors }: { name: string; color: string; colors: string[] }) {
  const [name, setName] = useState(initialName);
  const [color, setColor] = useState(initialColor);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const dirty = name.trim() !== initialName || color !== initialColor;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await updateProfile({ name, color });
          setNote(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
        });
      }}
    >
      <div>
        <label className="label" htmlFor="acct-name">
          Name
        </label>
        <input id="acct-name" className="input" value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} />
      </div>
      <fieldset>
        <legend className="label">Your color</legend>
        <p className="-mt-1 mb-2 text-footnote text-ink-2">Marks your receipts and your share of the spending.</p>
        <div className="flex flex-wrap gap-2">
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Color ${c}`}
              aria-pressed={c === color}
              onClick={() => setColor(c)}
              className="flex size-11 items-center justify-center rounded-full ring-offset-2 ring-offset-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent aria-pressed:ring-2 aria-pressed:ring-ink"
              style={{ background: c }}
            >
              {c === color && <Check size={18} className="text-white" />}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="flex items-center gap-3">
        <button type="submit" className="btn-primary" disabled={pending || !dirty}>
          {pending && <Loader2 size={16} className="animate-spin" />} Save
        </button>
        <Note note={note} />
      </div>
    </form>
  );
}

const APPEARANCE_OPTIONS: { value: Appearance; label: string; icon: typeof Sun }[] = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

/** Switch the page's theme now, cross-fading so the screen doesn't jump from bright to dark. */
function applyTheme(appearance: Appearance) {
  const swap = () => {
    document.documentElement.dataset.theme = appearance;
  };
  if (document.startViewTransition) document.startViewTransition(swap);
  else swap();
}

export function AppearancePicker({ value: initial }: { value: Appearance }) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const choose = (next: Appearance) => {
    const prev = value;
    setValue(next);
    setError(null);
    applyTheme(next);
    start(async () => {
      const r = await setAppearance(next);
      if (!r.ok) {
        setValue(prev);
        applyTheme(prev);
        setError(r.error);
      }
    });
  };
  return (
    <fieldset>
      <legend className="sr-only">Appearance</legend>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1">
        {APPEARANCE_OPTIONS.map((o) => (
          <label key={o.value}>
            <input type="radio" name="appearance" value={o.value} checked={value === o.value} onChange={() => choose(o.value)} className="peer sr-only" />
            <span className="flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-callout text-ink-2 transition-colors peer-checked:bg-surface peer-checked:font-medium peer-checked:text-ink peer-checked:shadow-[var(--shadow-card)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
              <o.icon size={16} aria-hidden />
              {o.label}
            </span>
          </label>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-callout text-bad">
          {error}
        </p>
      )}
    </fieldset>
  );
}

export function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (!hasPassword) return <p className="text-callout text-ink-2">You don&apos;t use a password here, so there&apos;s nothing to change.</p>;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setNote(null);
        if (next.length < 10) return setNote({ ok: false, text: "Use at least 10 characters." });
        if (next !== confirm) return setNote({ ok: false, text: "The new passwords don't match." });
        start(async () => {
          const res = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true });
          if (res.error) setNote({ ok: false, text: res.error.message ?? "Couldn't change it." });
          else {
            setCurrent("");
            setNext("");
            setConfirm("");
            setNote({ ok: true, text: "Password changed. Other devices were signed out." });
          }
        });
      }}
    >
      <div>
        <label className="label" htmlFor="pw-current">
          Current password
        </label>
        <input id="pw-current" type="password" className="input" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="pw-new">
            New password
          </label>
          <input id="pw-new" type="password" className="input" autoComplete="new-password" minLength={10} value={next} onChange={(e) => setNext(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="pw-confirm">
            New password again
          </label>
          <input id="pw-confirm" type="password" className="input" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" className="btn-secondary" disabled={pending || !current || !next}>
          {pending ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />} Change password
        </button>
        <Note note={note} />
      </div>
    </form>
  );
}

export function Passkeys({ passkeys }: { passkeys: { id: string; name: string; added: string; synced: boolean }[] }) {
  const router = useRouter();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [removing, setRemoving] = useState<string | null>(null);
  // Kept while the sheet closes, so its words don't change on the way out.
  const [asked, setAsked] = useState<{ id: string; name: string } | null>(null);
  const [asking, setAsking] = useState(false);
  async function remove(id: string) {
    setNote(null);
    setRemoving(id);
    const res = await authClient.passkey.deletePasskey({ id });
    setRemoving(null);
    setAsking(false);
    if (res.error) setNote({ ok: false, text: res.error.message ?? "Couldn't remove it." });
    else router.refresh();
  }
  return (
    <div className="space-y-3">
      {passkeys.length > 0 && (
        <ul className="divide-y divide-line">
          {passkeys.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-2.5">
              <Fingerprint size={18} className="shrink-0 text-accent" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-callout">{p.name}</p>
                <p className="text-footnote text-ink-3">
                  Added {p.added}
                  {p.synced ? " · synced across your devices" : ""}
                </p>
              </div>
              <button
                type="button"
                className="btn-ghost hit size-9 min-h-9 p-0 text-ink-3 hover:text-bad"
                aria-label={`Remove passkey ${p.name}`}
                aria-haspopup="dialog"
                disabled={removing === p.id}
                onClick={() => {
                  setAsked(p);
                  setAsking(true);
                }}
              >
                {removing === p.id ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
              </button>
            </li>
          ))}
        </ul>
      )}
      <Sheet
        open={asking}
        onClose={() => removing === null && setAsking(false)}
        title={`Remove ${asked?.name ?? "it"}?`}
        description="You won’t be able to sign in with it any more."
        footer={
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary h-auto min-h-12 py-2" disabled={removing !== null} onClick={() => setAsking(false)}>
              Keep it
            </button>
            <button type="button" className="btn-danger h-auto min-h-12 py-2" disabled={removing !== null} onClick={() => asked && remove(asked.id)}>
              {removing !== null && <Loader2 size={17} className="animate-spin" aria-hidden />} Remove
            </button>
          </div>
        }
      >
        {null}
      </Sheet>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-secondary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setNote(null);
              const res = await authClient.passkey.addPasskey({ name: deviceLabel(navigator.userAgent) });
              if (res?.error) {
                // Cancelling the system sheet isn't worth an error message.
                if (!/cancel|abort|not allowed/i.test(res.error.message ?? "")) setNote({ ok: false, text: res.error.message ?? "Couldn't add it." });
              } else {
                setNote({ ok: true, text: "Added. Next time, sign in with Face ID or your fingerprint." });
                router.refresh();
              }
            })
          }
        >
          {pending ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Add Face ID / passkey
        </button>
        <Note note={note} />
      </div>
    </div>
  );
}

export function GoogleLink({ accountId, canUnlink, error }: { accountId: string | null; canUnlink: boolean; error: string | null }) {
  const linked = accountId !== null;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(error && !linked ? { ok: false, text: error } : null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <GoogleIcon className="size-5" />
      <p className="min-w-0 flex-1 text-callout">{linked ? "Linked: you can sign in with Google." : "Not linked."}</p>
      {linked ? (
        canUnlink && (
          <button
            type="button"
            className="btn-ghost text-callout"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await authClient.unlinkAccount({ accountId: accountId! });
                if (res.error) setNote({ ok: false, text: res.error.message ?? "Couldn't unlink." });
                else router.refresh();
              })
            }
          >
            Unlink
          </button>
        )
      ) : (
        <button
          type="button"
          className="btn-secondary text-callout"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await authClient.linkSocial({ provider: "google", callbackURL: "/settings/account", errorCallbackURL: "/settings/account" });
              if (res.error) setNote({ ok: false, text: res.error.message ?? "Couldn't start Google sign-in." });
            })
          }
        >
          Link Google
        </button>
      )}
      <Note note={note} />
    </div>
  );
}

export function Sessions({ sessions }: { sessions: { id: string; device: string; detail: string; current: boolean }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const others = sessions.filter((s) => !s.current).length;
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line">
        {sessions.map((s) => (
          <li key={s.id} className="flex items-center gap-3 py-2.5">
            <Monitor size={18} className="shrink-0 text-ink-3" />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <p className="truncate text-callout">{s.device}</p>
                {s.current && <span className="chip shrink-0 bg-accent-soft text-accent">This device</span>}
              </div>
              <p className="text-footnote text-ink-3">{s.detail}</p>
            </div>
          </li>
        ))}
      </ul>
      {others > 0 && (
        <button
          type="button"
          className="btn-secondary text-callout"
          disabled={pending}
          onClick={() =>
            start(async () => {
              await authClient.revokeOtherSessions();
              router.refresh();
            })
          }
        >
          {pending ? <Loader2 size={16} className="animate-spin" /> : <LogOut size={16} />} Sign out {others === 1 ? "the other device" : `the other ${others} devices`}
        </button>
      )}
    </div>
  );
}
