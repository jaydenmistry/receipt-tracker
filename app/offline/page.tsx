import { WifiOff } from "lucide-react";
import Link from "next/link";

export const metadata = { title: "Offline" };

/**
 * Cached by the service worker and shown when a page can't load. Its scripts
 * may not be cached, so it works as plain HTML (Link renders a normal <a>).
 * The Scan page has its own offline copy.
 */
export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 px-6 pt-[env(safe-area-inset-top)] text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-surface-2 text-ink-2">
        <WifiOff size={26} />
      </span>
      <h1 className="text-2xl font-semibold">You&apos;re offline</h1>
      <p className="text-ink-2">
        Receipts need a connection to load. Anything you scan while offline is kept on this phone and uploads once you&apos;re back.
      </p>
      <Link href="/" className="btn-primary mt-2 w-full">
        Try again
      </Link>
      <Link href="/scan" className="btn-secondary w-full">
        Scan a receipt anyway
      </Link>
    </main>
  );
}
