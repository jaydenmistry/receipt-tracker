import "server-only";
import nodemailer from "nodemailer";
import { env } from "@/lib/env";

const ROLE_WORDS: Record<string, string> = {
  admin: "an admin (you can manage people and settings)",
  member: "a member (you can add and edit receipts)",
  viewer: "a viewer (you can look at everything)",
};

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function mailConfigured(): boolean {
  return env.smtp !== null;
}

/** Sends the one-time sign-up link. Returns false (never throws) if mail isn't set up or the send fails. */
export async function sendInviteEmail(input: { to: string; link: string; inviter: string; role: string; days: number }): Promise<boolean> {
  const smtp = env.smtp;
  if (!smtp) return false;
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: { user: smtp.user, pass: smtp.pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  const role = ROLE_WORDS[input.role] ?? ROLE_WORDS.member!;
  const text = [
    `${input.inviter} invited you to the household receipt tracker as ${role}.`,
    "",
    "Create your account here (the link works once and expires in " + input.days + " days):",
    input.link,
    "",
    "Sign up with this email address, by password or Google.",
  ].join("\n");
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:16px;line-height:1.5;color:#111827;max-width:480px">
<p>${escape(input.inviter)} invited you to the household receipt tracker as ${escape(role)}.</p>
<p><a href="${escape(input.link)}" style="display:inline-block;background:#2b5fd0;color:#fff;text-decoration:none;padding:12px 20px;border-radius:12px;font-weight:600">Create your account</a></p>
<p style="color:#6b7280;font-size:14px">The link works once and expires in ${input.days} days. Sign up with this email address, by password or Google.</p>
</div>`;
  try {
    await transport.sendMail({ from: smtp.from, to: input.to, subject: `${input.inviter} invited you to Receipts`, text, html });
    return true;
  } catch (err) {
    console.error("[mail] invite email failed:", err instanceof Error ? err.message : err);
    return false;
  } finally {
    transport.close();
  }
}
