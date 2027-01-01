# Receipts

A private receipt tracker for one household. Photograph a receipt (or upload it, share it from another app, or forward an email) and it gets read, filed and tracked. Claude reads each receipt
down to the line items. Receipts it's sure about file themselves; the rest wait in a short review queue.

- **Capture:** the Add button opens the camera from any page. Also upload (photos, HEIC, PDF, several pages per receipt), the phone's share sheet (on an iPhone through an Apple Shortcut, which also opens the camera from the Action button), email forwarding, and an offline queue that uploads later. Blurry photos are pointed out before they're saved, and each receipt prints itself on screen once it's read.
- **Reading:** Claude on your Claude subscription (or an API key, switchable in Settings → System), with Tesseract OCR as the fallback. Learned filing rules and duplicate detection.
- **Tracking:** budgets with alerts, warranties and return windows with reminders, recurring bills and subscriptions, tax-relevant purchases. Deleted receipts can be brought back for 30 days.
- **Stores:** a page per store, and price history for things bought often.
- **Bank charges:** upload any bank's CSV to match charges to receipts and see which ones have none. The file is read in the browser and never sent. Or connect a bank through Plaid and its charges come in by themselves.
- **Splitting:** say who paid and who it was for, evenly, by amount or by item. People who pay together, like parents, are one choice, and their receipts start out for both of them. "Everyone" splits evenly across the household. Someone whose things are mostly paid for by others, like a student's parents, picks them once: receipts start out covered by them, and in a split with friends they only owe that person's own part. Balances add up per person, with Settle up.
- **Card statements:** when someone pays back your whole card, each statement becomes a list. Leave out what's yours, part of a charge or a whole trip, and get a PDF of the rest to pass on. Only the card's holder sees these pages, and the PDF doesn't say what was left out.
- **Insights:** a short report on the 1st of each month: compared with last month and budgets, bigger-than-usual purchases, bills that changed.
- **Exports:** an Excel workbook, a PDF summary, a tax packet with receipt photos, and a year-end zip with every original.
- **Easy setup:** an admin signs someone’s phone in with a QR code and a one-time code. No password, a short tour, and receipts that weren’t clear ask one question at a time, with the total marked on the photo.
- **Several receipts in one photo:** lay them side by side and turn on "Several receipts in this photo". Claude outlines each one, you check the outlines, and each is cut out flat and filed on its own. Ones that look blurry, cut off, covered or too small are pointed out, and any of them can be photographed again by itself, before or after saving.
- **Sending things back:** photograph the return slip, then the receipt for dropping it off. The app watches the card for the refund (a card can be connected for just that, with nothing else on it shown to anyone), reminds everyone when it's late, and has the proof ready as a PDF.
- **Returns:** a refund receipt finds the purchase it came from, stops that item's reminders and gives the money back to whoever it was for. If it could be from several, Review asks. If the original isn't here, the refund still counts, and it's matched when the original turns up.
- **People:** invite-only accounts (admin, member, viewer), passwords, passkeys and Google sign-in. Receipts are shared with the household unless marked private.
- **Phone-first:** installable app (PWA) with push notifications, from iOS 16.4 and Chrome 111. On a wide computer screen the list stays beside the open receipt, and `/` searches from anywhere.

Stack: Next.js (App Router), TypeScript, Postgres (Drizzle), Better Auth, a Postgres job queue run by a separate worker process, Tailwind. One Docker image runs both the app and the worker.

## Local development

Needs Node 22+, Docker (for Postgres), and for OCR `tesseract` and `pdftoppm` (poppler) on the PATH.

```sh
docker run -d --name receipt-dev-db -p 127.0.0.1:54329:5432 -e POSTGRES_USER=receipts -e POSTGRES_PASSWORD=receipts -e POSTGRES_DB=receipts postgres:17-alpine
npm install
```

`.env.local`:

```sh
DATABASE_URL=postgresql://receipts:receipts@127.0.0.1:54329/receipts
BETTER_AUTH_SECRET=   # openssl rand -hex 32
APP_URL=http://localhost:3000
TZ=America/New_York
# Reads receipts with the Claude login on this machine. Never honoured in production.
CLAUDE_USE_LOCAL_LOGIN=1
```

```sh
npm run db:migrate                                   # schema + the starter categories
npm run cli -- create-invite you@example.com --role admin   # prints a sign-up link
npm run dev                                          # the app, on :3000
npm run worker                                       # reading, reminders, reports (second terminal)
npm run dev:seed                                     # optional: six months of demo receipts
```

Checks: `npm run typecheck`, `npm run lint`, `npm test`. `npm run test:e2e` builds the app and drives it in a phone-sized browser. It needs Docker and
the dev Postgres, and uses its own database, so your dev data stays as it is.

The SF Pro font isn't in the repo (its licence doesn't allow redistribution). Build the subset once from your own copy with `scripts/subset-font.sh path/to/SF-Pro.ttf`; without it the system
font is used.

## Deploying

It runs on a home server behind Traefik and Cloudflare. [`deploy/compose.yml`](deploy/compose.yml) is the stack:

| Service           | What it does                                                                     |
| ----------------- | -------------------------------------------------------------------------------- |
| `receipts-db`     | Postgres 17. Only reachable on the stack's internal network.                     |
| `receipts-app`    | The web app. Runs migrations on start. Traefik is the only way in.               |
| `receipts-worker` | Reads receipts with Claude, checks the mailbox, sends reminders and reports.     |
| `receipts-backup` | Nightly database dumps and a photo mirror, with a weekly restore test.           |

Secrets live in the server's `.env` (see [`deploy/env.example`](deploy/env.example)) and are never committed. The Claude token comes from `claude setup-token`. The app container refuses to
start if `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` is set, so an ambient key can't quietly replace the subscription.

First run:

```sh
scripts/subset-font.sh ~/SF_Pro/SF-Pro.ttf          # in the checkout; falls back to a throwaway container if there's no Python venv
docker compose up -d --build
docker compose exec receipts-app node dist/cli.mjs create-invite you@example.com --role admin
```

Updates: a timer on the server runs the deploy script when `main` moves. It backs up first, builds, restarts the app and worker, waits for them to be healthy and rolls back if they don't.

### Email receipts

Forward receipts to the household's Gmail address and they're filed like photos. Only mail from a household member's address (or an alias added under Settings → People) that passes
Gmail's DKIM/DMARC checks is filed; everything else is moved to a "Not filed" folder and listed under Settings → System. To turn it on, create a Gmail
[app password](https://myaccount.google.com/apppasswords) and set `RECEIPT_IMAP_PASSWORD` on the server. The same password sends invite emails.

### Connecting banks

Optional, through [Plaid](https://plaid.com) (its free trial plan covers 10 connections). Create an account, get production keys, and set `RECEIPT_PLAID_CLIENT_ID`, `RECEIPT_PLAID_SECRET` and
`RECEIPT_PLAID_TOKEN_KEY` (`openssl rand -hex 32`) on the server. People sign in on Plaid's own page, so the app never sees a bank password; the access token it gets is stored encrypted. The
worker fetches new charges every four hours. Pending charges are left out until they post.

### Claude: subscription or API key

By default receipts are read on the Claude subscription. When it hits its usage limit, new receipts get a quick OCR read and a full read once the limit resets. To pay per receipt instead (a
cent or two each), set `RECEIPT_ANTHROPIC_API_KEY` on the server and pick **API key** under Settings → System.

## Backups

Every night at 3:15 the backup container writes a Postgres dump and mirrors the photos into `${APPDATA}/receipt-tracker/backups`. It keeps every dump for 30 days, the first of each month
for a year, and the first of each year for good. Deleted photos stay in `uploads-deleted/` for 30 days. Once a week it restores the newest dump into a scratch database and compares the
counts. The server's offsite job copies the backups folder elsewhere. Admins get a push notification if backups go stale or a restore test fails; Settings → System shows the details.

Restoring:

```sh
docker compose stop receipts-app receipts-worker
docker compose exec -T receipts-db dropdb -U receipts receipts
docker compose exec -T receipts-db createdb -U receipts receipts
docker compose exec -T receipts-db pg_restore -U receipts -d receipts --no-owner < "$APPDATA/receipt-tracker/backups/db/receipts-<timestamp>.dump"
rsync -a "$APPDATA/receipt-tracker/backups/uploads/" "$APPDATA/receipt-tracker/uploads/"
docker compose start receipts-app receipts-worker
```

## Security

- Strict Content-Security-Policy with a per-request nonce, HSTS (preloadable), and the usual headers. It's built to get an A+ on securityheaders.com.
- Invite-only sign-up. Sessions are revoked when someone is disabled. Every receipt, file and export checks who's asking.
- No published ports: Traefik reaches the app over its own network and the database isn't reachable from outside the stack.
