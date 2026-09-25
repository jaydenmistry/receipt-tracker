import "server-only";
import { eq } from "drizzle-orm";
import { ImapFlow } from "imapflow";
import { simpleParser, type Attachment, type ParsedMail } from "mailparser";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { sniff } from "@/lib/images";
import { notifySystem } from "@/lib/notify";
import { IngestError, ingestReceipt, type IncomingFile } from "@/lib/receipts/ingest";
import { getSetting, setSetting, type SettingsShape } from "@/lib/settings";
import { textToPdf } from "./text-pdf";
import { senderVerified } from "./verify";

/**
 * Receipts forwarded to the household's intake Gmail.
 *
 * Each unread message in the inbox is filed under the household member it
 * came from, if Gmail vouches for the sender (see verify.ts), then moved to
 * the "Filed" label; anything else moves to "Not filed" and is listed on the
 * System page, without ever being sent to Claude.
 *
 *  - PDF attachments: one receipt each.
 *  - Photo attachments: one receipt, the photos as its pages.
 *  - Neither (most e-receipts): the email text, as a one-page PDF plus the
 *    full text for Claude to read.
 */

const NOT_FILED = "Not filed";
const MAX_PER_CHECK = 25;
const MAX_TEXT = 20_000;
// Below this an inline image is a logo or tracking pixel, not a receipt photo.
const MIN_INLINE_IMAGE = 40 * 1024;

type Outcome = { filed: true; receipts: number } | { filed: false; reason: string };

async function findMember(address: string) {
  const email = address.toLowerCase();
  const direct = await db.query.user.findFirst({ where: eq(schema.user.email, email) });
  if (direct) return direct.disabled ? null : direct;
  const alias = await db.query.userAliases.findFirst({ where: eq(schema.userAliases.email, email) });
  if (!alias) return null;
  const u = await db.query.user.findFirst({ where: eq(schema.user.id, alias.userId) });
  return u && !u.disabled ? u : null;
}

function receiptFiles(atts: Attachment[]): { pdfs: IncomingFile[]; images: IncomingFile[] } {
  const pdfs: IncomingFile[] = [];
  const images: IncomingFile[] = [];
  for (const a of atts) {
    const data = Buffer.isBuffer(a.content) ? a.content : null;
    if (!data) continue;
    const type = sniff(data);
    if (!type) continue;
    if (type === "pdf") pdfs.push({ data, name: a.filename ?? "receipt.pdf" });
    else if (a.contentDisposition === "attachment" || data.length >= MIN_INLINE_IMAGE) images.push({ data, name: a.filename ?? "photo" });
  }
  return { pdfs, images: images.slice(0, 10) };
}

function bodyText(mail: ParsedMail): string {
  const text = (mail.text ?? "").trim();
  if (text) return text;
  // mailparser leaves `text` empty for some HTML-only mail; strip tags as a fallback.
  const html = typeof mail.html === "string" ? mail.html : "";
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

export async function fileMessage(mail: ParsedMail): Promise<Outcome> {
  const from = mail.from?.value[0]?.address?.toLowerCase() ?? "";
  if (!from) return { filed: false, reason: "No sender address" };
  const member = await findMember(from);
  if (!member) return { filed: false, reason: "Sender isn't anyone in the household" };
  if (!senderVerified(mail.headerLines, from)) return { filed: false, reason: "Gmail couldn't confirm it really came from that address" };

  const subject = (mail.subject ?? "").trim().slice(0, 200);
  const messageId = (mail.messageId ?? `${from}:${mail.date?.toISOString() ?? Date.now()}:${subject}`).slice(0, 500);
  const text = bodyText(mail);
  const header = [`Subject: ${subject}`, `Date: ${mail.date?.toISOString().slice(0, 10) ?? ""}`].join("\n");
  const docText = `${header}\n\n${text}`.slice(0, MAX_TEXT);
  const note = subject ? `Emailed: ${subject}` : "Emailed";

  const { pdfs, images } = receiptFiles(mail.attachments ?? []);
  const batches: { files: IncomingFile[]; extraText: string | null }[] = [
    ...pdfs.map((f, i) => ({ files: [f], extraText: i === 0 ? docText : null })),
    ...(images.length ? [{ files: images, extraText: pdfs.length ? null : docText }] : []),
  ];
  if (batches.length === 0) {
    if (text.length < 40) return { filed: false, reason: "No receipt in it (no attachment and almost no text)" };
    batches.push({ files: [{ data: await textToPdf(subject || "Emailed receipt", text), name: "email.pdf" }], extraText: docText });
  }

  let created = 0;
  for (const [i, b] of batches.entries()) {
    const id = i === 0 ? messageId : `${messageId}#${i}`;
    const seen = await db.query.receipts.findFirst({ where: eq(schema.receipts.emailMessageId, id), columns: { id: true } });
    if (seen) continue;
    try {
      const r = await ingestReceipt({ files: b.files, uploadedById: member.id, source: "email", note, emailMessageId: id, extraText: b.extraText });
      if (!r.duplicate) created++;
    } catch (err) {
      if (err instanceof IngestError) {
        if (batches.length === 1) return { filed: false, reason: err.message };
        continue;
      }
      throw err;
    }
  }
  return { filed: true, receipts: created };
}

async function ensureMailbox(client: ImapFlow, name: string) {
  const boxes = await client.list();
  if (!boxes.some((b) => b.path === name)) await client.mailboxCreate(name).catch(() => {});
}

let running = false;

/** One pass over the inbox. Never throws: problems are recorded for the System page. */
export async function checkMailbox(): Promise<{ checked: number; filed: number; notFiled: number } | null> {
  const cfg = env.imap;
  if (!cfg || running) return null;
  running = true;
  const status: SettingsShape["emailStatus"] = await getSetting("emailStatus");
  const now = () => new Date().toISOString();
  let checked = 0;
  let filed = 0;
  let notFiled = 0;
  const client = new ImapFlow({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
    logger: false,
    connectionTimeout: 30_000,
    socketTimeout: 120_000,
  });
  try {
    await client.connect();
    const filedBox = cfg.processedMailbox ?? "Filed";
    await ensureMailbox(client, filedBox);
    await ensureMailbox(client, NOT_FILED);
    const lock = await client.getMailboxLock(cfg.mailbox);
    try {
      const uids = (await client.search({ seen: false }, { uid: true })) || [];
      for (const uid of uids.slice(0, MAX_PER_CHECK)) {
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (!msg || !msg.source) continue;
        checked++;
        let outcome: Outcome;
        let mail: ParsedMail | null = null;
        try {
          mail = await simpleParser(msg.source, { skipImageLinks: true, skipTextToHtml: true, maxHtmlLengthToParse: 2_000_000 });
          outcome = await fileMessage(mail);
        } catch (err) {
          outcome = { filed: false, reason: `Couldn't process it: ${err instanceof Error ? err.message : String(err)}`.slice(0, 200) };
        }
        if (outcome.filed) {
          filed++;
          status.filed += outcome.receipts;
          if (outcome.receipts) status.lastFiledAt = now();
        } else {
          notFiled++;
          status.notFiled = [
            { at: now(), from: (mail?.from?.text ?? "unknown").slice(0, 120), subject: (mail?.subject ?? "").slice(0, 160), reason: outcome.reason },
            ...status.notFiled,
          ].slice(0, 20);
        }
        await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
        await client.messageMove(String(uid), outcome.filed ? filedBox : NOT_FILED, { uid: true });
      }
    } finally {
      lock.release();
    }
    await client.logout();
    status.lastError = null;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const authFailed = /auth|credential|login|password/i.test(message) || (err as { authenticationFailed?: boolean }).authenticationFailed === true;
    status.lastError = { at: now(), message: authFailed ? "Gmail rejected the app password" : message.slice(0, 300) };
    client.close();
    await notifySystem(
      authFailed ? "email-auth" : "email-error",
      authFailed ? "Email intake can't sign in" : "Email intake is failing",
      authFailed ? `Gmail rejected the app password for ${cfg.user}. Make a new app password and update RECEIPT_IMAP_PASSWORD.` : `Checking ${cfg.user} failed: ${message.slice(0, 120)}`,
    ).catch(() => {});
  } finally {
    status.lastCheckAt = now();
    await setSetting("emailStatus", status).catch(() => {});
    running = false;
  }
  return { checked, filed, notFiled };
}
