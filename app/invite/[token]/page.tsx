import type { Metadata } from "next";
import Link from "next/link";
import { env } from "@/lib/env";
import { googleError } from "@/lib/google-errors";
import { findLiveInviteByToken } from "@/lib/invites";
import { AcceptInviteForm } from "./AcceptInviteForm";

export const metadata: Metadata = { title: "Join the household" };

const ROLE_COPY: Record<string, string> = {
  admin: "an admin (you can manage people, categories and settings)",
  member: "a member (you can add and edit receipts)",
  viewer: "a viewer (you can look at receipts and reports)",
};

export default async function InvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const { error } = await searchParams;
  const invite = await findLiveInviteByToken(token);

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-10">
      <div className="mb-6 text-center">
        <img src="/icons/icon-192.png" alt="" width={64} height={64} className="mx-auto mb-4 rounded-2xl" />
        <h1 className="text-title">Join Receipts</h1>
      </div>
      {invite ? (
        <>
          <p className="mb-5 text-center text-callout text-ink-2">
            You&apos;re invited as {ROLE_COPY[invite.role] ?? "a member"}.
          </p>
          <AcceptInviteForm token={token} email={invite.email} googleEnabled={env.google !== null} googleError={googleError(error)} />
        </>
      ) : (
        <div className="card p-5 text-center">
          <p className="text-callout text-ink-2">This invite link has expired or was already used. Ask an admin for a new one.</p>
          <Link href="/login" className="btn-secondary mt-4 w-full">
            Go to sign in
          </Link>
        </div>
      )}
    </main>
  );
}
