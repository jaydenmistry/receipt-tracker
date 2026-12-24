import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { env } from "@/lib/env";
import { googleError } from "@/lib/google-errors";
import { getCurrentUser } from "@/lib/session";
import { SignIn } from "./SignIn";

export const metadata: Metadata = { title: "Sign in" };

function safeNext(next: string | undefined): string {
  // Only same-site relative paths; never "//evil.com" or "/\evil.com".
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; source?: string; error?: string }> }) {
  const { next, source, error } = await searchParams;
  const target = safeNext(next);
  if (await getCurrentUser()) redirect(target);
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-10">
      <div className="mb-8 text-center">
        <img src="/icons/icon-192.png" alt="" width={64} height={64} className="mx-auto mb-4 rounded-2xl" />
        <h1 className="text-title">Receipts</h1>
        <p className="mt-1 text-callout text-ink-2">All the family’s receipts in one place</p>
      </div>
      <SignIn next={target} googleEnabled={env.google !== null} fromIcon={source === "pwa"} googleError={googleError(error)} />
      <p className="mt-8 text-center text-footnote text-ink-3">Invite only. Ask a household admin for a link.</p>
    </main>
  );
}
