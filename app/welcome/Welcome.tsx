"use client";

import { Fingerprint, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/client/auth-client";
import { deviceLabel } from "@/lib/device";

export function Welcome({ name }: { name: string }) {
  const router = useRouter();
  // null until the phone has said whether it can do it.
  const [canAsk, setCanAsk] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const known = window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.() ?? Promise.resolve(false);
    void known.then(setCanAsk, () => setCanAsk(false));
  }, []);

  const go = () => {
    router.replace("/");
    router.refresh();
  };
  async function save() {
    setBusy(true);
    setFailed(false);
    const res = await authClient.passkey.addPasskey({ name: deviceLabel(navigator.userAgent) }).catch(() => ({ error: { message: "failed" } }));
    // Saved on this phone before: just as good.
    if (!res?.error || /previously registered|already/i.test(res.error.message ?? "")) return go();
    setBusy(false);
    setFailed(true);
  }

  return (
    <div className="text-center">
      <img src="/icons/icon-192.png" alt="" width={72} height={72} className="mx-auto rounded-[1.25rem] shadow-[var(--shadow-card)]" />
      <h1 className="mt-5 text-large-title tracking-[-0.022em]">Hi, {name}</h1>
      <p className="mt-1 text-body text-ink-2">You’re signed in, and you’ll stay signed in on this phone.</p>
      {canAsk && (
        <div className="card mt-8 p-5">
          <Fingerprint size={40} className="mx-auto text-accent" aria-hidden />
          <h2 className="mt-3 text-headline text-balance">Use your fingerprint or face next time?</h2>
          <p className="mt-1 text-callout text-ink-2">It’s how you’d get back in if you were ever signed out.</p>
          {failed && (
            <p role="alert" className="mt-3 text-callout text-ink-2">
              That didn’t save. Try again, or skip it for now.
            </p>
          )}
          <div className="mt-5 grid gap-2">
            <button type="button" className="btn-primary h-14 text-headline" disabled={busy} onClick={save}>
              {busy && <Loader2 size={18} className="animate-spin" aria-hidden />} Yes
            </button>
            <button type="button" className="btn-secondary h-14 text-headline" disabled={busy} onClick={go}>
              Not now
            </button>
          </div>
        </div>
      )}
      {canAsk === false && (
        <button type="button" className="btn-primary mt-8 h-14 w-full text-headline" onClick={go}>
          Continue
        </button>
      )}
    </div>
  );
}
