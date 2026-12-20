"use client";

import { ChevronLeft, Fingerprint, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore } from "react";
import { authClient } from "@/lib/client/auth-client";
import { LoginForm } from "./LoginForm";

const standalone = "(display-mode: standalone)";
const subscribe = (cb: () => void) => {
  const mq = matchMedia(standalone);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

/** In the installed app the code comes first, for a phone someone is setting up. In a browser, the usual ways to sign in do. */
export function SignIn({ next, googleEnabled, fromIcon, googleError }: { next: string; googleEnabled: boolean; fromIcon: boolean; googleError: string | null }) {
  const app = useSyncExternalStore(
    subscribe,
    () => matchMedia(standalone).matches,
    () => false,
  );
  const [chosen, setChosen] = useState<"code" | "other" | null>(googleError ? "other" : null);
  const view = chosen ?? (fromIcon || app ? "code" : "other");
  const link = "pressable mx-auto flex min-h-11 items-center gap-1 rounded-lg px-3 text-callout font-medium text-accent";
  return view === "code" ? (
    <div className="space-y-3">
      <CodeForm next={next} />
      <button type="button" className={link} onClick={() => setChosen("other")}>
        Other ways to sign in
      </button>
    </div>
  ) : (
    <div className="space-y-3">
      <LoginForm next={next} googleEnabled={googleEnabled} googleError={googleError} />
      <button type="button" className={link} onClick={() => setChosen("code")}>
        {(fromIcon || app) && <ChevronLeft size={18} aria-hidden />} I have a code
      </button>
    </div>
  );
}

function CodeForm({ next }: { next: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [digits, setDigits] = useState("");
  const [busy, setBusy] = useState<null | "code" | "passkey">(null);
  const [error, setError] = useState<string | null>(null);
  const shown = digits.length > 4 ? `${digits.slice(0, 4)} ${digits.slice(4)}` : digits;

  async function submit(code: string) {
    setBusy("code");
    setError(null);
    const res = await authClient.$fetch("/sign-in/phone-code", { method: "POST", body: { code } }).catch(() => null);
    if (res && !res.error) {
      router.replace("/welcome");
      router.refresh();
      return; // stays busy until the next page is there
    }
    setBusy(null);
    setDigits("");
    setError(res?.error?.message ?? "No connection. Try again.");
    input.current?.focus();
  }

  async function passkey() {
    setBusy("passkey");
    setError(null);
    const res = await authClient.signIn.passkey();
    if (res && !res.error) {
      router.replace(next);
      router.refresh();
      return;
    }
    setBusy(null);
    setError("That didn’t work. Use a code, or another way to sign in.");
  }

  return (
    <div className="card p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (digits.length === 8) void submit(digits);
        }}
      >
        <label htmlFor="code" className="block text-center text-headline">
          Type the code you were given
        </label>
        <input
          ref={input}
          id="code"
          className="input tnum mt-4 h-16 px-1 text-center text-[min(1.75rem,8vw)] font-semibold tracking-[0.04em]"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="0000 0000"
          maxLength={12}
          readOnly={busy !== null}
          value={shown}
          aria-invalid={error !== null || undefined}
          aria-describedby={error ? "code-error" : undefined}
          onChange={(e) => {
            const d = e.target.value.replace(/\D/g, "").slice(0, 8);
            setDigits(d);
            // The last digit is enough: no button to find.
            if (d.length === 8 && busy === null) void submit(d);
          }}
        />
        {error && (
          <p id="code-error" role="alert" className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-callout text-bad">
            {error}
          </p>
        )}
        {busy === "code" && (
          <p role="status" className="mt-3 flex items-center justify-center gap-2 text-callout text-ink-2">
            <Loader2 size={17} className="animate-spin" aria-hidden /> Signing in…
          </p>
        )}
      </form>
      <button type="button" className="btn-secondary mt-4 h-auto min-h-12 w-full py-2" disabled={busy !== null} onClick={passkey}>
        {busy === "passkey" ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Fingerprint size={20} aria-hidden />} Use fingerprint or face
      </button>
    </div>
  );
}
