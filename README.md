# Impetus Research HR portal

The internal HR system for Impetus Research (Delhi and Bengaluru). It covers employees, salary slips, official documents, leave, attendance, holidays, expenses, the helpdesk, announcements and onboarding. It's a single Next.js app: the pages and the server run together, so there is one thing to deploy.

- What's built, what's left and the known limits: [IMPLEMENTATION.md](IMPLEMENTATION.md)
- Licences for bundled fonts and libraries: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)

## Requirements

- Node.js 20.9 or newer (developed on Node 26)
- For production: PostgreSQL 14 or newer, and a persistent disk for encrypted files
- A Google Workspace mailbox with an app password for sending email (jobs@impetus-research.com)

## Run it locally

```bash
npm install
cp .env.example .env.local     # then fill in AUTH_SECRET and FILE_ENCRYPTION_KEY
npm run dev                    # http://localhost:3000
```

Development uses an embedded PostgreSQL (PGlite) stored in `./.data/pglite`, so no database server is needed. On the first request the app:

1. applies the database migrations,
2. creates the Delhi and Bengaluru branches, the default roles, leave types, expense categories, salary and document templates,
3. imports the 2027 holidays from `seed-data/LIST OF HOLIDAYS _2027.xlsx`,
4. encrypts the company stamp and signature from `private/official-assets/` into private storage.

Each step runs once. Later changes made in the portal are never overwritten.

Sign in with one of the two Superadmin addresses: `admin@impetus-research.com` or `aakarsh0324@gmail.com`. Without SMTP settings, set `DEV_LOG_OTP=true` and the sign-in code is printed to the terminal instead of being emailed. This never happens in production.

Optional fictional data for the charts (development only, and the accounts it creates can't sign in):

```bash
npm run db:demo
```

## Checks

```bash
npm run lint
npm run typecheck
npm test          # unit and security tests on a throwaway in-memory database
npm run build
```

## Environment variables

All variables are listed with explanations in [.env.example](.env.example). The ones that matter most:

| Variable | Needed | What it's for |
| --- | --- | --- |
| `APP_URL` | Yes | Public address of the portal, used in email links |
| `DATABASE_URL` | Production | PostgreSQL connection string. Empty means the embedded dev database |
| `AUTH_SECRET` | Yes | Signs sessions and sign-in codes (`openssl rand -hex 32`) |
| `FILE_ENCRYPTION_KEY` | Yes | Encrypts every stored file (`openssl rand -base64 32`). **Back it up**: without it, stored files are unreadable |
| `STORAGE_DIR` | Yes | Persistent private folder for the encrypted files |
| `SMTP_*`, `MAIL_FROM` | Yes | Outgoing email (see below) |
| `CRON_SECRET` | If using an external scheduler | Protects `/api/cron` |
| `DISABLE_BACKGROUND_WORKER` | Serverless only | Turns off the built-in timer |

## Email and sign-in codes

Sign-in is passwordless: people enter their work email and receive a 6-digit code.

- A code expires after 10 minutes. It works once, allows 5 wrong guesses, and a new one can be requested after 60 seconds.
- Each address can request at most 5 codes an hour, and each network at most 30.
- Only `@impetus-research.com` addresses that belong to an active employee can sign in, plus the two named Superadmins. An unknown address gets the same on-screen answer, but no email is sent.
- Superadmins confirm a fresh code before sensitive changes such as roles, permissions, and stamp or signature files.

Email goes through Google's SMTP server using an app password for jobs@impetus-research.com:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=jobs@impetus-research.com
SMTP_PASSWORD=<16-character app password, spaces allowed>
```

Sign-in codes are sent immediately. Everything else goes into a queue that the background worker sends every minute: salary slips, including those scheduled for a later date, notices and reminders. Failed sends are retried 5 times with increasing gaps. A Superadmin can switch email notifications off for the whole company in Settings, and each person can choose which emails they get on their Notifications page.

## Private storage

- Every uploaded or generated file (salary slips, letters, receipts, employee documents, the stamp and signature) is encrypted with AES-256-GCM and written to `STORAGE_DIR`. Nothing private is served from `public/`.
- Files are only served through `/api/files/<id>`, which checks permissions on every request and sends `Cache-Control: private, no-store`.
- The stamp and signature are never sent to the browser as files. They're added to a PDF on the server, and only for people holding the stamp or signature permission. Each use is logged with the user, document, employee, asset version and time. A Superadmin can replace or revoke them in Settings, under Stamp and signature.
- `private/`, `storage/`, `.data/`, `seed-data/*.xlsx` and `.env*` are git-ignored. Keep it that way.

The stamp and signature are graphical images placed on the PDF, like a scanned signature. They are **not** a cryptographic digital signature, and the portal says so wherever they're applied.

## Deploying

There are two ways to host it. Both serve the pages and the backend from the one Next.js app.

### Option A: Vercel with Neon (no server to manage)

The database is the Neon project `aged-mode-85029989`. Files go to a private Vercel Blob store, because Vercel's own disk is wiped between requests. Neon and Vercel can belong to different accounts: the database addresses are copied into Vercel by hand.

1. **Neon:** copy the `production` branch's two connection strings (Neon console, **Connect**): pooled for `DATABASE_URL`, and with pooling off for `DATABASE_URL_UNPOOLED`.
2. **Secrets:** generate new ones; don't reuse the development values.

   ```bash
   openssl rand -hex 32      # AUTH_SECRET
   openssl rand -base64 32   # FILE_ENCRYPTION_KEY (keep a copy somewhere safe)
   openssl rand -hex 24      # CRON_SECRET
   ```

3. **Vercel:** import the GitHub repository `CallMeChandler/hrms-impetus`, but don't deploy yet.
4. **Storage, Create, Blob:** choose **private** access and connect it to the project. This sets `BLOB_READ_WRITE_TOKEN`, and the app then stores files there automatically.
5. **Settings, Environment Variables:** add `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `AUTH_SECRET`, `FILE_ENCRYPTION_KEY`, `CRON_SECRET`, `APP_URL` (the Vercel address, or your domain), `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` and `MAIL_FROM`.
6. Deploy. The production database already has its tables, roles, both Superadmin accounts, the two offices and the 2026 and 2027 holidays. Later migrations run on the first request after a deploy.
7. Sign in as a Superadmin and upload the stamp and signature in **Settings, Stamp and signature**. They aren't in the repository.
8. Optional: add your domain (for example `hr.impetus-research.com`) under **Settings, Domains**, then update `APP_URL` and redeploy.

What's different on Vercel:

- **Background work.** `vercel.json` has Vercel Cron call `/api/cron` once a day at 00:30 UTC (06:00 in India), which fits the Hobby plan. Vercel sends `CRON_SECRET` with the call. That daily run sends birthday, anniversary and holiday notices and tidies old sign-in data.
- **Email that's due straight away** (sign-in codes, published salary slips, notices) is sent as soon as the action finishes, without waiting for cron.
- **Email scheduled for later** (salary slips set to go out on a date, scheduled announcements) needs a call to `/api/cron` more often than once a day. Either point a free scheduler such as cron-job.org at it every 5 to 15 minutes, with the header `Authorization: Bearer <CRON_SECRET>`, or, on the Pro plan, change the schedule in `vercel.json` to `* * * * *`.
- **Plan.** Vercel's Hobby plan is meant for non-commercial use. A company portal may need Pro.
- **Uploads are limited to 4 MB**, because Vercel refuses larger request bodies. Elsewhere the limit is 15 MB.
- **Back up** the Neon database (Neon keeps point-in-time history; take a regular `pg_dump` as well), the Blob store, and `FILE_ENCRYPTION_KEY`.

The repository is linked to Neon with `neon init` (see `neon.ts`; the local link lives in the git-ignored `.neon` file). Local development keeps using the embedded database in `./.data`, so it never touches production: `DATABASE_URL` stays empty in `.env.local`, and the production addresses are kept there as `NEON_PRODUCTION_DATABASE_URL` and `NEON_PRODUCTION_DATABASE_URL_UNPOOLED`. `neon env pull` writes `DATABASE_URL` again, so empty it afterwards.

### Option B: a server with a persistent disk

A small VPS, Railway, Render or Fly.io with a volume all work.

1. Create a PostgreSQL database and set `DATABASE_URL`.
2. Set the other variables from `.env.example`. Generate new `AUTH_SECRET`, `FILE_ENCRYPTION_KEY` and `CRON_SECRET` values for production; don't reuse the development ones.
3. Point `STORAGE_DIR` at a persistent volume.
4. Copy two things to the server once, outside the repository: `seed-data/LIST OF HOLIDAYS _2027.xlsx` and `private/official-assets/` (the extracted `stamp.png` and `signature.png`). They're only read on first start. Delete `private/official-assets/` from the server afterwards; the encrypted copies live in storage.
5. Build and start:

   ```bash
   npm ci
   npm run build
   npm run db:migrate   # optional: the app also migrates on start
   npm start            # listens on PORT, default 3000
   ```

6. Put HTTPS in front of it (Caddy, nginx or the platform's proxy). Session cookies are `Secure` in production, so plain HTTP won't sign anyone in.

Migrations run automatically on start. On PostgreSQL they take an advisory lock, so several instances starting at once won't clash. When the schema changes, run `npm run db:generate`, commit the new file in `drizzle/`, and deploy.

### Background work

On a server (option B) the app runs its own timer every minute. It sends queued email, publishes scheduled announcements, and each day sends birthday and anniversary notices and holiday reminders three days ahead. On a platform that can't keep a timer alive, set `DISABLE_BACKGROUND_WORKER=true` and call the endpoint every minute:

```bash
curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://hr.impetus-research.com/api/cron
```

### Backups

Back up all three together:

- the PostgreSQL database (`pg_dump`, daily),
- the `STORAGE_DIR` folder,
- `FILE_ENCRYPTION_KEY`, kept somewhere separate and safe.

A database without the storage folder has no documents. A storage folder without the key can't be read.

## Project layout

```
src/app/(auth)        sign-in
src/app/(app)         portal pages (dashboard, employees, payslips, documents, ...)
src/app/api           file downloads, PDFs, exports, cron
src/server/auth       OTP, sessions, permission checks
src/server/services   business rules; every function checks permissions itself
src/server/pdf        salary slip and letter PDF rendering
src/server/db         schema, first-run setup, defaults
src/server/jobs.ts    background work
drizzle/              SQL migrations
tests/                vitest suites
scripts/              migrate and demo-data scripts
```
