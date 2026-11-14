"use client";

import { Check, ChevronRight, Copy, Loader2, Mail, Plus, Send, X } from "lucide-react";
import { useState, useTransition } from "react";
import { Avatar } from "@/components/Badges";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";
import { addAlias, inviteSomeone, removeAlias, revokeInvite, setDisabled, setRole } from "./actions";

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

const ROLES = [
  ["admin", "Admin", "Everything, plus people and settings"],
  ["member", "Member", "Adds and edits receipts"],
  ["viewer", "Viewer", "Looks, doesn't touch"],
] as const;

interface Person {
  id: string;
  name: string;
  email: string;
  color: string;
  role: string;
  disabled: boolean;
  isMe: boolean;
  joined: string;
  aliases: string[] | null;
}

/** A person in the list; tapping opens their details, with disabling kept apart at the bottom, in red. */
export function PersonRow({ person: p }: { person: Person }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useAction();
  const first = p.name.split(" ")[0];
  const role = ROLES.find(([v]) => v === p.role)?.[1] ?? p.role;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2 active:bg-surface-2 ${p.disabled ? "opacity-60" : ""}`}>
        <Avatar name={p.name} color={p.color} size={36} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body">
            {p.name}
            {p.isMe && <span className="text-ink-3"> (you)</span>}
          </span>
          <span className="block truncate text-footnote text-ink-2">{p.email}</span>
        </span>
        <span className="shrink-0 text-body text-ink-2">{p.disabled ? "Disabled" : role}</span>
        <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title={p.name} description={`${p.email} · joined ${p.joined}`}>
        <div className="space-y-6">
          <fieldset disabled={pending || p.disabled}>
            <legend className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">Role</legend>
            <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
              {ROLES.map(([value, label, help]) => (
                <label key={value} className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 has-disabled:cursor-default has-disabled:opacity-60">
                  <input type="radio" name={`role-${p.id}`} value={value} checked={p.role === value} onChange={() => run(() => setRole(p.id, value))} className="peer sr-only" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-body">{label}</span>
                    <span className="block text-footnote text-ink-2">{help}</span>
                  </span>
                  <Check size={20} className="shrink-0 text-accent opacity-0 peer-checked:opacity-100" aria-hidden />
                </label>
              ))}
            </div>
          </fieldset>

          {p.aliases && (
            <section>
              <h3 className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">Forwards receipts from</h3>
              <div className="rounded-2xl bg-surface-2 px-4 py-2">
                <p className="flex items-center gap-2 py-1 text-callout">
                  <Mail size={14} className="shrink-0 text-ink-3" aria-hidden />
                  {p.email}
                </p>
                <Aliases userId={p.id} aliases={p.aliases} />
              </div>
            </section>
          )}

          {error && (
            <p className="px-4 text-callout text-bad" role="alert">
              {error}
            </p>
          )}

          {!p.isMe && (
            <div className="overflow-hidden rounded-2xl bg-surface-2">
              <button
                type="button"
                disabled={pending}
                className={`flex min-h-12 w-full items-center justify-center gap-2 px-4 text-body ${p.disabled ? "text-accent" : "text-bad"} hover:brightness-95 disabled:opacity-60`}
                onClick={() =>
                  run(async () => {
                    const r = await setDisabled(p.id, !p.disabled);
                    if (r.ok && !p.disabled) {
                      setOpen(false);
                      toast({ message: `${first} can't sign in now`, action: { label: "Undo", run: async () => void (await setDisabled(p.id, false)) } });
                    }
                    return r;
                  })
                }
              >
                {pending && <Loader2 size={16} className="animate-spin" aria-hidden />}
                {p.disabled ? `Let ${first} sign in again` : `Disable ${first}'s account`}
              </button>
            </div>
          )}
          {!p.isMe && !p.disabled && <p className="-mt-4 px-4 text-footnote text-ink-2">They&apos;re signed out and can&apos;t sign in. Their receipts stay.</p>}
        </div>
      </Sheet>
    </>
  );
}

export function Aliases({ userId, aliases }: { userId: string; aliases: string[] }) {
  const { pending, error, run } = useAction();
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  return (
    <div className="mt-2 space-y-1.5 text-callout">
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
          <input type="email" className="input max-w-64 text-callout" placeholder="other@address.com" aria-label="Other email address" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          <button type="submit" className="btn-secondary min-h-9 px-3 text-callout" disabled={pending}>
            Add
          </button>
          <button type="button" className="btn-ghost min-h-9 px-2 text-callout" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <button type="button" className="btn-ghost -ml-2 min-h-8 px-2 text-footnote text-accent" onClick={() => setAdding(true)}>
          <Plus size={14} /> Another address they forward receipts from
        </button>
      )}
      {error && <p className="text-footnote text-bad">{error}</p>}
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
        <p className="text-callout">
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
          <input readOnly className="input min-w-0 flex-1 font-mono text-caption" value={result.link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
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
          className="btn-ghost text-callout"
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
      <p className="text-footnote text-ink-2">{(() => {
          const r = ROLES.find(([v]) => v === role);
          return r ? `${r[1]}: ${r[2].toLowerCase()}` : role;
        })()}
        . They sign up with this address, by password or Google.</p>
      {error && <p className="text-callout text-bad">{error}</p>}
      <button type="submit" className="btn-primary" disabled={pending || !email}>
        {pending && <Loader2 size={16} className="animate-spin" />} Create invite link
      </button>
    </form>
  );
}

export function RevokeInvite({ id }: { id: string }) {
  const { pending, run } = useAction();
  return (
    <button type="button" className="pressable -my-2 flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-callout text-bad" disabled={pending} onClick={() => run(() => revokeInvite(id))}>
      {pending && <Loader2 size={14} className="animate-spin" aria-hidden />} Revoke
    </button>
  );
}
