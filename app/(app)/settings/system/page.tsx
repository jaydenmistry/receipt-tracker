import { and, count, eq, gt, isNull, sql } from "drizzle-orm";
import { CircleAlert, CircleCheck, CircleDashed, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { signInRejected } from "@/lib/ai/problem";
import { backupProblem, readBackupStatus } from "@/lib/backups";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { plural } from "@/lib/format";
import { phoneCodeLog } from "@/lib/phone-codes";
import { connectionHealth } from "@/lib/plaid/connections";
import { requireUser } from "@/lib/session";
import { getSetting } from "@/lib/settings";
import { ProviderSwitch, RetryFailed } from "./SystemControls";

export const metadata = { title: "System" };

type Tone = "good" | "warn" | "bad" | "idle";
const TONE: Record<Tone, { icon: LucideIcon; cls: string }> = {
  good: { icon: CircleCheck, cls: "text-good" },
  warn: { icon: CircleAlert, cls: "text-warn" },
  bad: { icon: CircleAlert, cls: "text-bad" },
  idle: { icon: CircleDashed, cls: "text-ink-3" },
};

function when(iso: string | null | undefined): string {
  if (!iso) return "never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "unknown";
  const mins = Math.round((Date.now() - d.getTime()) / 60_000);
  if (mins >= 0 && mins < 1) return "just now";
  if (mins >= 0 && mins < 60) return `${mins} min ago`;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: sameYear ? undefined : "numeric", hour: "numeric", minute: "2-digit", timeZone: env.timezone }).format(d);
}

function bytes(n: number | null): string {
  if (n === null) return "–";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function Section({ title, tone, status, children }: { title: string; tone: Tone; status: string; children: ReactNode }) {
  const { icon: Icon, cls } = TONE[tone];
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-start gap-3">
        <Icon size={20} className={`mt-0.5 shrink-0 ${cls}`} aria-hidden />
        <div className="min-w-0">
          <h2 className="text-body font-semibold">{title}</h2>
          <p className="text-callout text-ink-2">{status}</p>
        </div>
      </div>
      <div className="space-y-3 pl-8">{children}</div>
    </section>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-callout">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-3">{k}</dt>
          <dd className="min-w-0 break-words text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Everything the page shows, worked out per request. */
async function load() {
  const r = schema.receipts;
  const j = schema.jobs;
  const [ai, choice, limitedUntil, lastError, lastSuccess, workerSeen, email, backup, receiptCounts, jobCounts] = await Promise.all([
    getSetting("aiStatus"),
    getSetting("aiProviderChoice"),
    getSetting("aiLimitedUntil"),
    getSetting("aiLastError"),
    getSetting("aiLastSuccessAt"),
    getSetting("workerSeenAt"),
    getSetting("emailStatus"),
    readBackupStatus(),
    db.select({ status: r.status, n: count() }).from(r).where(isNull(r.deletedAt)).groupBy(r.status),
    db
      .select({ status: j.status, n: count() })
      .from(j)
      .where(and(sql`${j.status} in ('pending', 'running', 'failed')`, gt(j.createdAt, new Date(Date.now() - 7 * 86_400_000))))
      .groupBy(j.status),
  ]);
  const receiptsBy = new Map(receiptCounts.map((x) => [x.status, x.n]));
  const jobsBy = new Map(jobCounts.map((x) => [x.status, x.n]));
  const failed = receiptsBy.get("failed") ?? 0;
  const processing = receiptsBy.get("processing") ?? 0;
  const [failedJobs] = await db.select({ n: count() }).from(j).where(and(eq(j.status, "failed"), gt(j.createdAt, new Date(Date.now() - 7 * 86_400_000))));

  // Worker
  const workerUp = Boolean(workerSeen && Date.now() - Date.parse(workerSeen) < 5 * 60_000);

  // Claude
  const limited = limitedUntil && Date.parse(limitedUntil) > Date.now() ? limitedUntil : null;
  let aiTone: Tone = "good";
  let aiStatus = "Reading receipts.";
  if (!ai) [aiTone, aiStatus] = ["idle", "Waiting for the background worker to report in."];
  else if (ai.provider === "off") [aiTone, aiStatus] = ["idle", "Switched off on the server (AI_PROVIDER=off). Receipts get basic OCR only."];
  else if (!ai.configured) [aiTone, aiStatus] = ["bad", ai.provider === "api" ? "No API key on the server." : "No Claude token on the server (RECEIPT_CLAUDE_OAUTH_TOKEN)."];
  else if (signInRejected(lastError, lastSuccess)) [aiTone, aiStatus] = ["bad", ai.provider === "api" ? "Claude rejected the API key on the server (RECEIPT_ANTHROPIC_API_KEY)." : "Claude rejected the token on the server (RECEIPT_CLAUDE_OAUTH_TOKEN). It may be cut short or have run out."];
  else if (limited) [aiTone, aiStatus] = ["warn", `Usage limit reached. Full reads resume ${when(limited)}; until then receipts get a quick OCR read.`];
  else if (!lastSuccess) [aiTone, aiStatus] = ["idle", "Ready, but it hasn’t read a receipt yet."];
  const providerLocked = env.aiProvider === "api" ? "Set to API on the server (AI_PROVIDER=api)." : env.aiProvider === "off" ? "AI is off on the server (AI_PROVIDER=off)." : null;
  const shownChoice = ai?.provider === "api" ? "api" : choice;

  // Email
  const emailOn = Boolean(email.lastCheckAt);
  const emailErr = email.lastError && (!email.lastCheckAt || Date.parse(email.lastError.at) >= Date.parse(email.lastCheckAt)) ? email.lastError : null;
  const [emailTone, emailStatus]: [Tone, string] = !env.imapAddress
    ? ["idle", "Not set up."]
    : !emailOn
      ? ["idle", "Waiting for the mailbox password (RECEIPT_IMAP_PASSWORD, a Gmail app password) on the server."]
      : emailErr
        ? ["bad", emailErr.message]
        : ["good", `Checked ${when(email.lastCheckAt)}.`];

  // Backups
  const problem = env.backupDir ? backupProblem(backup) : null;
  const [backupTone, backupStatus]: [Tone, string] = !env.backupDir
    ? ["idle", "Not set up on this server."]
    : problem
      ? [backup ? "bad" : "idle", problem]
      : ["good", `Last backup ${when(backup?.lastSuccessAt)}.`];

  return { ai, lastError, lastSuccess, workerSeen, email, backup, failed, processing, jobsBy, failedJobs, workerUp, aiTone, aiStatus, providerLocked, shownChoice, emailOn, emailTone, emailStatus, backupTone, backupStatus };
}

export default async function SystemPage() {
  await requireUser("admin");
  const [codes, banks] = await Promise.all([phoneCodeLog(), connectionHealth()]);
  const { ai, lastError, lastSuccess, workerSeen, email, backup, failed, processing, jobsBy, failedJobs, workerUp, aiTone, aiStatus, providerLocked, shownChoice, emailOn, emailTone, emailStatus, backupTone, backupStatus } = await load();

  return (
    <>
      <PageHeader title="System" subtitle="How the behind-the-scenes parts are doing." back={{ href: "/settings", label: "Settings" }} />
      <PageBody>
        <div className="max-w-2xl space-y-3">
          <Section title="Background worker" tone={workerUp ? "good" : "bad"} status={workerUp ? "Running." : workerSeen ? `Not seen since ${when(workerSeen)}.` : "Hasn't started yet."}>
            <Facts
              rows={[
                ["Reading now", processing ? plural(processing, "receipt") : "nothing"],
                ["Queued", plural((jobsBy.get("pending") ?? 0) + (jobsBy.get("running") ?? 0), "job")],
                ["Failed jobs", failedJobs?.n ? `${failedJobs.n} this week` : "none this week"],
              ]}
            />
          </Section>

          <Section title="Claude" tone={aiTone} status={aiStatus}>
            <Facts
              rows={[
                ["Model", ai?.model ?? env.aiModel],
                ["Last good read", when(lastSuccess)],
                ...(lastError ? ([["Last error", `${when(lastError.at)}: ${lastError.message}`]] as [string, ReactNode][]) : []),
                ["Couldn't be read", failed ? plural(failed, "receipt") : "none"],
              ]}
            />
            {failed > 0 && <RetryFailed count={failed} />}
            <ProviderSwitch choice={shownChoice} apiKeyAvailable={Boolean(ai?.apiKeyAvailable)} locked={providerLocked} />
          </Section>

          <Section title="Bank connections" tone={!banks.on ? "idle" : banks.login || banks.problems ? "warn" : banks.total ? "good" : "idle"} status={!banks.on ? "Waiting for Plaid’s keys on the server (RECEIPT_PLAID_CLIENT_ID, RECEIPT_PLAID_SECRET and RECEIPT_PLAID_TOKEN_KEY)." : banks.total === 0 ? "Ready. Nobody has connected a bank yet." : `${plural(banks.total, "bank")} connected. New charges fetched ${when(banks.syncedAt?.toISOString())}.`}>
            {(banks.login > 0 || banks.problems > 0) && (
              <Facts
                rows={[
                  ["Need signing in", banks.login || "none"],
                  ["Trouble last time", banks.problems || "none"],
                ]}
              />
            )}
          </Section>

          <Section title="Email receipts" tone={emailTone} status={emailStatus}>
            {env.imapAddress && (
              <Facts
                rows={[
                  ["Forward to", <span key="a" className="font-medium">{env.imapAddress}</span>],
                  ["Filed", emailOn ? `${plural(email.filed, "receipt")}${email.lastFiledAt ? `, last ${when(email.lastFiledAt)}` : ""}` : "–"],
                ]}
              />
            )}
            {env.imapAddress && (
              <p className="text-footnote text-ink-3">
                Only mail from household members&apos; addresses is filed. Add other addresses people send from under <Link href="/settings/household" className="text-accent">Household</Link>.
              </p>
            )}
            {email.notFiled.length > 0 && (
              <div>
                <h3 className="mb-1 text-callout font-medium">Recently not filed</h3>
                <ul className="divide-y divide-line text-callout">
                  {email.notFiled.slice(0, 8).map((m, i) => (
                    <li key={`${m.at}-${i}`} className="py-1.5">
                      <p className="truncate">{m.subject || "(no subject)"}</p>
                      <p className="truncate text-footnote text-ink-3">
                        {m.from} · {when(m.at)} · {m.reason}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Section>

          <Section title="Phone setup codes" tone={codes.guessed ? "warn" : "good"} status={codes.wrongToday ? `${plural(codes.wrongToday, "wrong code")} typed in the last day.` : "No wrong codes typed in the last day."}>
            {codes.codes.length > 0 && (
              <ul className="divide-y divide-line text-callout">
                {codes.codes.map((c) => (
                  <li key={c.id} className="py-1.5">
                    <p>
                      {c.name}: {c.usedAt ? `used on ${c.usedOn}, ${when(c.usedAt.toISOString())}` : c.cancelledFor === "guesses" ? "cancelled after too many wrong codes" : c.cancelledAt ? "replaced by a newer code" : c.expiresAt < new Date() ? "not used" : "waiting"}
                    </p>
                    <p className="text-footnote text-ink-3">
                      Made {c.by ? `by ${c.by}, ` : ""}
                      {when(c.createdAt.toISOString())}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Backups" tone={backupTone} status={backupStatus}>
            {backup && (
              <Facts
                rows={[
                  ["Last run", `${when(backup.lastRunAt)}${backup.lastRunOk === false ? " (failed)" : ""}`],
                  ["Database copies", backup.dumps === null ? "–" : `${backup.dumps}, newest ${bytes(backup.dumpBytes)}`],
                  ["Photos copied", backup.photos === null ? "–" : String(backup.photos)],
                  [
                    "Restore test",
                    backup.lastRestoreCheckAt ? `${backup.lastRestoreCheckOk ? "Passed" : "Failed"} ${when(backup.lastRestoreCheckAt)}${backup.restoreCheckNote && !backup.lastRestoreCheckOk ? `: ${backup.restoreCheckNote}` : ""}` : "Not run yet",
                  ],
                ]}
              />
            )}
            {env.backupDir && <p className="text-footnote text-ink-3">Nightly at 3:15 AM: 30 daily, 12 monthly and yearly copies, plus an offsite copy. The restore test runs weekly.</p>}
          </Section>
        </div>
      </PageBody>
    </>
  );
}
