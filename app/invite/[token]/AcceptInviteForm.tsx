"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { GoogleIcon } from "@/components/GoogleIcon";
import { authClient } from "@/lib/client/auth-client";
import { armInvite } from "../actions";

export function AcceptInviteForm({ token, email, googleEnabled, googleError }: { token: string; email: string; googleEnabled: boolean; googleError: string | null }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState<null | "password" | "google">(null);
  const [error, setError] = useState<string | null>(googleError);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 10) return setError("Use at least 10 characters.");
    if (password !== confirm) return setError("The passwords don't match.");
    setBusy("password");
    const armed = await armInvite(token);
    if (!armed.ok) {
      setBusy(null);
      return setError(armed.error);
    }
    const res = await authClient.signUp.email({ email, password, name: name.trim() || email.split("@")[0]! });
    setBusy(null);
    if (res.error) return setError(res.error.message ?? "Couldn't create your account.");
    router.replace("/?welcome=1");
    router.refresh();
  }

  async function onGoogle() {
    setError(null);
    setBusy("google");
    const armed = await armInvite(token);
    if (!armed.ok) {
      setBusy(null);
      return setError(armed.error);
    }
    const res = await authClient.signIn.social({
      provider: "google",
      requestSignUp: true,
      callbackURL: "/?welcome=1",
      errorCallbackURL: `/invite/${encodeURIComponent(token)}`,
    });
    if (res?.error) {
      setBusy(null);
      setError(res.error.message ?? "Google sign-in failed.");
    }
  }

  return (
    <div className="card p-5">
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input id="email" className="input opacity-70" value={email} readOnly autoComplete="username" />
        </div>
        <div>
          <label className="label" htmlFor="name">
            Your name
          </label>
          <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
        </div>
        <div>
          <label className="label" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            className="input"
            type="password"
            autoComplete="new-password"
            minLength={10}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="confirm">
            Confirm password
          </label>
          <input
            id="confirm"
            className="input"
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </div>
        {error && (
          <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-callout text-bad">
            {error}
          </p>
        )}
        <button type="submit" className="btn-primary w-full" disabled={busy !== null}>
          {busy === "password" && <Loader2 className="size-4 animate-spin" />}
          Create account
        </button>
      </form>
      {googleEnabled && (
        <>
          <div className="my-5 flex items-center gap-3 text-footnote text-ink-3">
            <span className="h-px flex-1 bg-line" />
            or
            <span className="h-px flex-1 bg-line" />
          </div>
          <button type="button" onClick={onGoogle} className="btn-secondary w-full" disabled={busy !== null}>
            {busy === "google" ? <Loader2 className="size-4 animate-spin" /> : <GoogleIcon />}
            Continue with Google ({email})
          </button>
        </>
      )}
      <p className="mt-4 text-center text-footnote text-ink-3">You can add Face ID sign-in after you join.</p>
    </div>
  );
}
