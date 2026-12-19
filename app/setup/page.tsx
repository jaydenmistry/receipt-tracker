import type { Metadata } from "next";
import { headers } from "next/headers";
import { browserFrom } from "@/lib/install-steps";
import { InstallGuide } from "./InstallGuide";

export const metadata: Metadata = { title: "Set up your phone" };

/** The first page someone sees on their phone: one job, putting the app on the Home Screen. Signing in comes after, inside the app. */
export default async function SetupPage() {
  const h = await headers();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-[calc(env(safe-area-inset-bottom)+2.5rem)]">
      {/* The browser may offer to install before the page is interactive: keep the offer until it is. */}
      <script nonce={h.get("x-nonce") ?? undefined} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: `addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.rtInstall=e;dispatchEvent(new Event("rt-install"))})` }} />
      <InstallGuide browser={browserFrom(h.get("user-agent") ?? "")} />
    </main>
  );
}
