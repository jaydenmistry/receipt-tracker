"use client";

import { Check, Copy, Loader2, Mail, Plus, Send, X } from "lucide-react";
import { useState, useTransition } from "react";
import { addAlias, inviteSomeone, removeAlias, revokeInvite, setDisabled, setRole } from "./actions";

const ROLE_HELP: Record<string, string> = {
  admin: "Admin: everything, plus people and settings",
  member: "Member: add and edit receipts",
  viewer: "Viewer: look, don't touch",
};

function useAction() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.error ?? "Something went wrong.");
    });
  return { pending, error, run };
}

export function PersonControls({ id, role, disabled, isMe }: { id: string; role: string; disabled: boolean; isMe: boolean }) {
  const { pending, error, run } = useAction();
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="input min-h-9 w-auto py-1 text-sm"
          aria-label="Role"
          value={role}
          disabled={pending || disabled}
          onChange={(e) => run(() => setRole(id, e.target.value))}
          title={ROLE_HELP[role]}
        >
          <option value="admin">Admin</option>
          <option value="member">Member</option>
          <option value="viewer">Viewer</option>
        </select>
        {!isMe && (
          <button type="button" className={`btn-ghost min-h-9 px-2 text-sm ${disabled ? "text-accent" : "text-bad"}`} disabled={pending} onClick={() => run(() => setDisabled(id, !disabled))}>
            {pending && <Loader2 size={14} className="animate-spin" />}
            {disabled ? "Enable" : "Disable"}
          </button>
        )}
      </div>
      {error && <p className="text-xs text-bad">{error}</p>}
    </div>
  );
}

export function Aliases({ userId, aliases }: { userId: string; aliases: string[] }) {
  const { pending, error, run } = useAction();
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  return (
    <div className="mt-2 space-y-1.5 text-sm">
      {aliases.map((a) => (
        <div key={a} className="flex items-center gap-2 text-ink-2">
          <Mail size={14} className="shrink-0" />
          <span className="min-w-0 truncate">{a}</span>
          <button type="button" className="btn-ghost size-7 min-h-7 p-0 text-ink-3 hover:text-bad" aria-label={`Remove ${a}`} disabled={pending} onClick={() => run(() => removeAlias(a))}>
            <X size={14} />
          </button>
        </div>
      ))}
      {adding ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const r = await addAlias(userId, email);
              if (r.ok) {
                setEmail("");
                setAdding(false);
              }
              return r;
            });
          }}
        >
          <input type="email" className="input min-h-9 max-w-64 py-1 text-sm" placeholder="other@address.com" aria-label="Other email address" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          <button type="submit" className="btn-secondary min-h-9 px-3 text-sm" disabled={pending}>
            Add
          </button>
          <button type="button" className="btn-ghost min-h-9 px-2 text-sm" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <button type="button" className="btn-ghost -ml-2 min-h-8 px-2 text-xs text-accent" onClick={() => setAdding(true)}>
          <Plus size={14} /> Another address they forward receipts from
        </button>
      )}
      {error && <p className="text-xs text-bad">{error}</p>}
    </div>
  );
}

export function InviteForm() {
  const [email, setEmail] = useState("");
  const [role, setRoleValue] = useState("member");
  const [result, setResult] = useState<{ link: string; email: string; days: number; emailed: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const { pending, error, run } = useAction();

  if (result) {
    return (
      <div className="space-y-3">
        <p className="text-sm">
          {result.emailed ? (
            <>
              Emailed to <span className="font-medium">{result.email}</span>. You can also send the link yourself.
            </>
          ) : (
            <>
              Send this link to <span className="font-medium">{result.email}</span>.
            </>
          )}{" "}
          It works once and expires in {result.days} days, and won&apos;t be shown again.
        </p>
        <div className="flex gap-2">
          <input readOnly className="input min-w-0 flex-1 font-mono text-xs" value={result.link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
          <button
            type="button"
            className="btn-primary shrink-0"
            onClick={async () => {
              await navigator.clipboard.writeText(result.link);
              setCopied(true);
            }}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copied" : "Copy"}
          </button>
        </div>
        {"share" in navigator && (
          <button type="button" className="btn-secondary w-full sm:w-auto" onClick={() => navigator.share({ title: "Join our receipts", text: "Here's your invite to our household receipt tracker:", url: result.link }).catch(() => {})}>
            <Send size={16} /> Share…
          </button>
        )}
        <button
          type="button"
          className="btn-ghost text-sm"
          onClick={() => {
            setResult(null);
            setEmail("");
            setCopied(false);
          }}
        >
          Invite someone else
        </button>
      </div>
    );
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const r = await inviteSomeone(email, role);
          if (r.ok) setResult(r);
          return r;
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <div>
          <label className="label" htmlFor="inv-email">
            Their email
          </label>
          <input id="inv-email" type="email" className="input" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="inv-role">
            Role
          </label>
          <select id="inv-role" className="input sm:w-36" value={role} onChange={(e) => setRoleValue(e.target.value)}>
            <option value="member">Member</option>
            <option value="viewer">Viewer</option>
            <option value="admin">Admin</option>
          </select>
        </div>
      </div>
      <p className="text-xs text-ink-2">{ROLE_HELP[role]}. They sign up with this address, by password or Google.</p>
      {error && <p className="text-sm text-bad">{error}</p>}
      <button type="submit" className="btn-primary" disabled={pending || !email}>
        {pending && <Loader2 size={16} className="animate-spin" />} Create invite link
      </button>
    </form>
  );
}

export function RevokeInvite({ id }: { id: string }) {
  const { pending, run } = useAction();
  return (
    <button type="button" className="btn-ghost min-h-8 px-2 text-xs text-bad" disabled={pending} onClick={() => run(() => revokeInvite(id))}>
      {pending && <Loader2 size={12} className="animate-spin" />} Revoke
    </button>
  );
}
