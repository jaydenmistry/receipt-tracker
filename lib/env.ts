/**
 * Runtime configuration, read lazily so `next build` never needs real values.
 * Blank strings count as unset: compose renders `${VAR:-}` as "".
 */

function read(name: string): string | undefined {
  const v = process.env[name];
  if (v === undefined) return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

function required(name: string): string {
  const v = read(name);
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

function int(name: string, fallback: number): number {
  const v = read(name);
  if (!v) return fallback;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

export type AiProvider = "subscription" | "api" | "off";

export const env = {
  get databaseUrl() {
    return required("DATABASE_URL");
  },
  /** Public origin, e.g. https://receipts.jmistry.com (no trailing slash). */
  get appUrl() {
    return (read("APP_URL") ?? "http://localhost:3000").replace(/\/+$/, "");
  },
  get authSecret() {
    return required("BETTER_AUTH_SECRET");
  },
  get uploadDir() {
    return read("UPLOAD_DIR") ?? "./data/uploads";
  },
  get backupDir() {
    return read("BACKUP_DIR");
  },
  get timezone() {
    return read("TZ") ?? "America/New_York";
  },
  get maxUploadBytes() {
    return int("MAX_UPLOAD_MB", 25) * 1024 * 1024;
  },
  /** Bootstrap: the only address allowed to sign up while there are no users. */
  get bootstrapAdminEmail() {
    return read("ADMIN_EMAIL")?.toLowerCase();
  },
  get google() {
    const clientId = read("GOOGLE_CLIENT_ID");
    const clientSecret = read("GOOGLE_CLIENT_SECRET");
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  },
  get aiProvider(): AiProvider {
    const v = (read("AI_PROVIDER") ?? "subscription").toLowerCase();
    return v === "api" || v === "off" ? v : "subscription";
  },
  get aiModel() {
    return read("AI_MODEL") ?? "claude-sonnet-5-5";
  },
  get aiEffort(): "low" | "medium" | "high" {
    const v = read("AI_EFFORT");
    return v === "low" || v === "high" ? v : "medium";
  },
  get aiTimeoutMs() {
    return int("AI_TIMEOUT_SECONDS", 180) * 1000;
  },
  get claudeOauthToken() {
    return read("CLAUDE_CODE_OAUTH_TOKEN");
  },
  /** Deliberately NOT ANTHROPIC_API_KEY: see lib/ai/env-guard.ts. */
  get anthropicApiKey() {
    return read("RECEIPT_ANTHROPIC_API_KEY");
  },
  /** Optional: without these the app generates keys once and keeps them in the database. */
  get vapid() {
    const publicKey = read("VAPID_PUBLIC_KEY");
    const privateKey = read("VAPID_PRIVATE_KEY");
    return publicKey && privateKey ? { publicKey, privateKey } : null;
  },
  /** Contact for push services; Apple rejects localhost, so default to the site URL. */
  get vapidSubject() {
    const explicit = read("VAPID_SUBJECT");
    if (explicit) return explicit;
    const url = env.appUrl;
    return url.startsWith("https://") ? url : "mailto:receipts@example.com";
  },
  get imap() {
    const host = read("IMAP_HOST");
    const user = read("IMAP_USER");
    const pass = read("IMAP_PASSWORD");
    if (!host || !user || !pass) return null;
    return {
      host,
      port: int("IMAP_PORT", 993),
      secure: (read("IMAP_TLS") ?? "true") !== "false",
      user,
      pass,
      mailbox: read("IMAP_MAILBOX") ?? "INBOX",
      processedMailbox: read("IMAP_PROCESSED_MAILBOX"),
      pollSeconds: Math.max(60, int("IMAP_POLL_SECONDS", 120)),
    };
  },
  /** The address people forward receipts to; shown in the app. Not a secret. */
  get imapAddress() {
    return read("IMAP_ADDRESS") ?? read("IMAP_USER");
  },
  /** Outgoing mail, used only for invite emails. */
  get smtp() {
    const host = read("SMTP_HOST");
    const user = read("SMTP_USER");
    const pass = read("SMTP_PASSWORD");
    if (!host || !user || !pass) return null;
    const port = int("SMTP_PORT", 465);
    return { host, port, secure: port === 465, user, pass, from: read("SMTP_FROM") ?? user };
  },
  /** Connecting to banks. All three, in the app and the worker, or it's off. */
  get plaid() {
    const clientId = read("PLAID_CLIENT_ID");
    const secret = read("PLAID_SECRET");
    const tokenKey = read("PLAID_TOKEN_KEY");
    if (!clientId || !secret || !tokenKey || tokenKey.length < 32) return null;
    const which = read("PLAID_ENV") ?? "production";
    // A stand-in on this computer, for tests. Never anywhere else: it gets the keys.
    const url = which === "sandbox" ? "https://sandbox.plaid.com" : /^http:\/\/127\.0\.0\.1:\d+$/.test(which) ? which : "https://production.plaid.com";
    return { clientId, secret, tokenKey, url };
  },
  get discordWebhookUrl() {
    return read("DISCORD_WEBHOOK_URL");
  },
  get workerConcurrency() {
    return Math.max(1, int("WORKER_CONCURRENCY", 1));
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
};
