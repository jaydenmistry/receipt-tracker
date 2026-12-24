# Receipt Tracker — Plan

A private, self-hosted receipt tracker for the Mistry household. Snap a receipt on
your phone; Claude reads it, files it, and the app keeps budgets, warranties, tax
records and reports up to date.

Hosted on **hp-envy** (home server) at **https://receipts.jmistry.com**.

---

## 1. Decisions (from the planning interview, 2026-12-20)

| Area | Decision |
| --- | --- |
| Stack | Next.js 16 (App Router) + TypeScript + Tailwind v4, one image for the web app and the worker |
| Client | Installable PWA: camera capture, share target, offline upload queue |
| Database | PostgreSQL 17 (own container, `receipt-tracker-db`) via Drizzle ORM |
| Files | Local volume: `${APPDATA}/receipt-tracker/uploads` |
| Accounts | Own login per person; roles **Admin / Member / Viewer**; invite-only |
| Sign-in | Email + password, passkeys (Face ID / fingerprint), Google |
| Privacy | Receipts shared with the household by default; any receipt can be marked private |
| Households | Just one family |
| Capture | Camera, photo/PDF upload, multi-page receipts, several receipts in one photo, phone share sheet, email forwarding (IMAP) |
| Extraction | Full detail: merchant, date/time, subtotal, tax, tip, discounts, total, payment method, card last 4, every line item with qty, price and category |
| Filing | Auto-file confident results; uncertain ones go to a **Needs review** queue |
| AI | Claude **Sonnet** (`claude-sonnet-5-5`) via Jayden's **Pro** subscription (`CLAUDE_CODE_OAUTH_TOKEN`, Claude Agent SDK), with a switch to an Anthropic API key |
| AI fallback | Local Tesseract OCR when the subscription is rate-limited or the token fails; re-run with Claude later |
| AI features | Monthly insights report, warranty & return detection, smart categorization rules learned from corrections |
| Volume | 50–200 receipts / month |
| Purpose | Budgeting & spending, taxes & deductions, warranties & returns |
| Categories | Household preset (~20 with subcategories), editable by admins |
| Exports | CSV / Excel, PDF expense reports (with images), year-end ZIP archive |
| Currency | USD only |
| Budgets | Per-category monthly, overall monthly, per-person view, recurring & subscription detection |
| Notifications | Web Push to installed PWAs |
| Hosting | hp-envy, plain docker compose in `~/docker/stacks/receipt-tracker`, Traefik v3, wildcard cert |
| Ingress | Public through a **Cloudflare-proxied** DNS record (no new port forwards; home IP hidden). No Authelia: the app's own auth is the front door |
| Backups | Sidecar keeps a tiered archive (30 daily / 12 monthly / yearly forever) of DB dumps; uploads + archive are picked up by the server's restic offsite job (ridge → oci-a1) |
| Rollout | `homelab-home-2` installs the stack with an auto-deploy systemd timer (deploys when `origin/main` moves) |
| Look | Clean & calm: minimal, light/dark following the phone, large tap targets, one accent colour |

### The subscription caveat

Anthropic's Consumer Terms say *"You also may not make your Account available to anyone
else."* Running receipts that other family members upload through Jayden's subscription is a
gray area. Jayden chose to start on the subscription anyway. The app keeps a one-variable switch
(`RECEIPT_AI_PROVIDER=api` + `RECEIPT_ANTHROPIC_API_KEY`) to move to pay-per-use. At this volume
that costs roughly $1–4/month on Sonnet.

---

## 2. Architecture

```
 phone (PWA) ──HTTPS──▶ Cloudflare ──▶ Traefik (hp-envy) ──▶ receipt-app  (Next.js :3000)
                                                               │  ▲
                                         jobs table + NOTIFY   ▼  │ reads
                                                        receipt-db (Postgres 17)
                                                               ▲  │
                                                               │  ▼
                                                        receipt-worker (Node)
                                                         ├─ Claude Agent SDK ──▶ Anthropic (subscription)
                                                         ├─ tesseract (local OCR fallback)
                                                         ├─ IMAP poller (email receipts)
                                                         ├─ crons: reminders, budgets, recurring, insights
                                                         └─ web-push ──▶ FCM / APNs ──▶ phones
                                                        receipt-backup (pg_dump, tiered retention)
```

* **One image, two commands** (same as internship-tracker): `node server.js` for the app and
  `node dist/worker.mjs` for the worker. Migrations run only in the app container, before it serves.
* **Job queue** in Postgres: a `jobs` table claimed with `FOR UPDATE SKIP LOCKED`, woken by
  `LISTEN/NOTIFY`, with a 10s poll as backup. When Claude reports a usage limit, pending AI jobs
  are pushed back to the reset time, and the OCR fallback files the receipt in the meantime.
* **Files** are content-addressed under `uploads/`: original, AI copy (≤1600px JPEG, EXIF
  stripped) and thumbnail. Every file request goes through the app, which checks visibility and
  never trusts raw paths.
* **Networks:** db/worker/backup sit on an internal network; only the app joins `traefik_net`
  (plus an egress network for Google OAuth). The worker gets egress for Anthropic, IMAP and push.

## 3. Data model (Drizzle)

| Table | Purpose |
| --- | --- |
| `users`, `sessions`, `accounts`, `verifications`, `passkeys` | Better Auth (role: admin/member/viewer, display colour) |
| `invites` | Admin-created, hashed single-use tokens with role + expiry |
| `categories` | Preset + custom, parent/child, icon, colour, default tax type |
| `merchants` | Normalised merchant names + aliases + default category |
| `receipts` | Header fields (money in integer cents), status, source, visibility, owner, uploader, AI metadata, review reasons, OCR text, perceptual hash, full-text search vector, soft delete |
| `receipt_files` | Pages / PDFs / email HTML per receipt |
| `line_items` | Description, qty, unit price, total, category, tax type, warranty flag |
| `warranties` | Return-by and warranty-until per item/receipt, reminder state |
| `category_rules` | Learned "merchant/keyword → category (+ tax type)" rules with hit counts |
| `budgets`, `budget_alerts` | Monthly per-category and overall budgets; dedupe for 80% / 100% alerts |
| `recurring_series` | Detected repeat merchants / subscriptions |
| `push_subscriptions`, `notification_prefs` | Web Push endpoints and per-user toggles |
| `insights` | Monthly AI report (markdown) + the stats it was built from |
| `jobs` | The work queue |
| `receipt_events` | Audit trail (created, extracted, edited, reviewed, …) |
| `settings` | Key/value: AI model, AI health (last OK, limited-until, last error), IMAP state |

## 4. AI pipeline

1. **Ingest** (app): store original(s); create the AI copy + thumbnail with `sharp` (auto-rotate,
   strip EXIF/GPS, HEIC→JPEG); compute dHash + SHA-256 and check for duplicates; insert the
   receipt with status `processing` and queue `extract`.
2. **Extract** (worker), with Claude through the Agent SDK:
   * The Claude Code subprocess is locked down: no tools, no MCP, no settings, no
     session on disk, an allowlisted env, a temp `HOME`, and `verbatimPrompts`.
   * Pages go in as base64 image blocks (PDFs as text when they have a text layer, else
     rasterised pages); email receipts go in as text.
   * Prompt includes the category list and the top learned rules; output is validated JSON
     (`outputFormat: json_schema`) checked again with zod.
3. **Post-process**: apply rules (rules beat the model), normalise the merchant, compute
   confidence checks (line items sum ≈ subtotal, subtotal + tax + tip − discounts ≈ total, date
   not in the future, low model confidence, unknown category) → `filed` or `needs_review`
   with reasons. Create warranty/return records. Re-check duplicates by merchant+date+total.
   Push "needs review" to the uploader.
4. **Fallback**: if Claude is usage-limited or unauthenticated → Tesseract OCR + heuristic parser
   (merchant, date, total, tax) → `needs_review` with reason `ocr_only`, and an `extract` job
   scheduled for the reset time. Admins get one push per outage.
5. **Learning**: when someone changes a category in review, the app offers "Always file
   *Merchant* / items like *X* as *Category*". Accepting creates a rule.
6. **Monthly insights** (1st of the month, 08:00): aggregate stats in SQL → one text-only Claude
   call → stored report + push.

## 5. Features by phase

**Phase 1: Foundation**
Project scaffold, Drizzle schema + migrations, Better Auth (password, invites, roles), app shell
with bottom tab bar, PWA manifest + icons, health endpoint, Dockerfile, compose, entrypoint.

**Phase 2: Capture & AI**
Scan flow (camera, multi-page, uploads, PDFs), image pipeline, job queue + worker, Claude
extraction (subscription + API-key switch), OCR fallback, review queue, receipt list/detail/edit,
categories + preset seed, rules learning, duplicate detection, audit trail.

**Phase 3: Money**
Dashboard (month spend, budget rings, category breakdown, recent receipts, review count),
budgets (per-category + overall, alerts), per-person view, recurring/subscription detection,
search + filters, warranties & returns page, tax year view.

**Phase 4: Reach**
Web Push (subscribe, prefs, deliver, prune dead endpoints), share target, offline upload queue,
passkeys, Google sign-in, email forwarding via IMAP.

**Phase 5: Reports & ops**
Monthly insights, CSV/Excel export, PDF expense report, year-end ZIP archive, backup sidecar with
tiered retention + health check, deploy script + systemd units, docs, handoff to homelab-home-2.

**After that:** stores with price history, bank CSV matching, and splitting: see [next-features-plan.md](next-features-plan.md). All three are built, and so is [easier onboarding](onboarding-plan.md).

## 6. Security

* Phone setup codes: eight digits, 15 minutes, one use, never for an admin, cancelled after ten wrong guesses.
* Invite-only: sign-up is disabled; Google sign-in only for emails that already have an account.
* Better Auth rate limiting on auth routes, trusting `X-Forwarded-For` only from Traefik (the app
  is reachable only via `traefik_net`).
* Viewer role is read-only; private receipts are visible only to the people in them (owner, uploader, payer, anyone they're split with). Checked
  in one authorization helper used by every query and file route.
* Uploads: type sniffing by magic bytes, size limits, images re-encoded by sharp, filenames never
  taken from the client.
* The Claude subprocess gets only `PATH`, `HOME`, `CLAUDE_CONFIG_DIR` and the token, and boot
  fails if `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` is set ambiently (that would silently
  switch billing).
* Secrets only in `~/docker/.env` (`RECEIPT_*`), never in the image.

## 7. Deployment (hp-envy)

* Source: `${SRC_ROOT}/receipt-tracker` (git clone), image `receipt-tracker:local`.
* Stack: `~/docker/stacks/receipt-tracker/compose.yml` (template in `deploy/compose.yml`).
* Data: `${APPDATA}/receipt-tracker/{db,uploads,backups}`.
* Offsite: add a `dump receipt-tracker.sql receipt-tracker-db …` line and exclude only
  `$A/receipt-tracker/db` in `bin/backup-offsite.sh`.
* Auto-deploy: `bin/deploy-receipt-tracker.sh` + `receipt-tracker-deploy.{service,timer}`
  (template in `deploy/`): backup before deploy, build, health-gated rollout, rollback on failure.
* DNS: Jayden adds a proxied (orange-cloud) A record for `receipts` in Cloudflare; Pi-hole
  CNAME is automatic from the Host() label.
* Monitoring: Uptime Kuma monitor on `/api/health`; Discord webhook for deploy and backup alerts.
