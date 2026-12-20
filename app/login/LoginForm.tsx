"use client";

import { Fingerprint, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { GoogleIcon } from "@/components/GoogleIcon";
import { authClient } from "@/lib/client/auth-client";

export function LoginForm({ next, googleEnabled, googleError }: { next: string; googleEnabled: boolean; googleError: string | null }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<null | "password" | "passkey" | "google">(null);
  const [error, setError] = useState<string | null>(googleError);

  // Passkey autofill: the browser offers saved passkeys from the email field.
  useEffect(() => {
    if (typeof window === "undefined" || !window.PublicKeyCredential?.isConditionalMediationAvailable) return;
    let cancelled = false;
    void window.PublicKeyCredential.isConditionalMediationAvailable().then(async (ok) => {
      if (!ok || cancelled) return;
      const res = await authClient.signIn.passkey({ autoFill: true });
      if (!cancelled && res && !res.error) {
        router.replace(next);
        router.refresh();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [next, router]);

  async function onPassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy("password");
    setError(null);
    const res = await authClient.signIn.email({ email, password, rememberMe: true });
    setBusy(null);
    if (res.error) {
      setError(res.error.status === 429 ? "Too many attempts. Wait a few minutes and try again." : "Wrong email or password.");
      return;
    }
    router.replace(next);
    router.refresh();
  }

  async function onPasskey() {
    setBusy("passkey");
    setError(null);
    const res = await authClient.signIn.passkey();
    setBusy(null);
    if (res?.error) {
      setError("That passkey didn't work. Try your password, then add a passkey in Settings.");
      return;
    }
    router.replace(next);
    router.refresh();
  }

  async function onGoogle() {
    setBusy("google");
    setError(null);
    const res = await authClient.signIn.social({ provider: "google", callbackURL: next, errorCallbackURL: "/login" });
    if (res?.error) {
      setBusy(null);
      setError(res.error.message ?? "Google sign-in failed.");
    }
  }

  return (
    <div className="card p-5">
      <form onSubmit={onPassword} className="space-y-4">
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            className="input"
            type="email"
            inputMode="email"
            autoComplete="username webauthn"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            className="input"
            type="password"
            autoComplete="current-password webauthn"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        {error && (
          <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-callout text-bad">
            {error}
          </p>
        )}
        <button type="submit" className="btn-primary w-full" disabled={busy !== null}>
          {busy === "password" && <Loader2 className="size-4 animate-spin" />}
          Sign in
        </button>
      </form>

      <div className="my-5 flex items-center gap-3 text-footnote text-ink-3">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>

      <div className="space-y-2.5">
        <button type="button" onClick={onPasskey} className="btn-secondary w-full" disabled={busy !== null}>
          {busy === "passkey" ? <Loader2 className="size-4 animate-spin" /> : <Fingerprint className="size-5" />}
          Sign in with Face ID / passkey
        </button>
        {googleEnabled && (
          <button type="button" onClick={onGoogle} className="btn-secondary w-full" disabled={busy !== null}>
            {busy === "google" ? <Loader2 className="size-4 animate-spin" /> : <GoogleIcon />}
            Continue with Google
          </button>
        )}
      </div>
    </div>
  );
}
