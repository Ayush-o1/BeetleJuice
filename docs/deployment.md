# Deployment

How the public BeetleJuice demo is hosted. Everything here runs on free tiers; nothing is paid for.

| | URL |
|---|---|
| Product site | https://beetlejuice-recon.onrender.com |
| Live demo (application) | https://beetlejuice-demo.onrender.com |
| Health check | https://beetlejuice-demo.onrender.com/api/health (`{"status":"ok"}` when the app can reach the database) |

## Components

```
visitor ──HTTPS──► Render CDN ──► product site (site/, static)
visitor ──HTTPS──► Render edge ──► web service: Express API + in-process run worker (Node 24)
                                        │
                                        └──TLS verify-full (pinned Supabase root CA)──► Supabase PostgreSQL 17
```

| Part | Provider and plan | Region | Configuration |
|---|---|---|---|
| Product site | Render static site, free | global CDN | [`site/render.yaml`](../site/render.yaml) Blueprint: publishes `site/`, sets CSP and other headers |
| Application | Render web service `beetlejuice-demo`, free | Singapore | build `npm ci --omit=dev`; start `npm run migrate && npm start`; health check `/api/health`; auto-deploys `main` |
| Run worker | inside the web process (`WORKER_IN_PROCESS=true`) | | runs are queued in PostgreSQL with a lease, so a restart mid-run is recovered |
| Database | Supabase project `beetlejuice`, free | ap-southeast-1 (Singapore) | database `beetlejuice_demo`, owned by a dedicated role `beetlejuice_app` |

Why these: the application needs a long-running Node process (the worker polls the database) and PostgreSQL with
triggers, advisory locks and transactions, so static or serverless hosting alone would not run it. Render's free
web service runs the process; Render's own free PostgreSQL expires after 30 days, so the database is on Supabase,
whose free databases do not expire.

## Application environment

Set in the Render dashboard (Environment). Values marked *secret* exist only there.

| Variable | Value | |
|---|---|---|
| `NODE_ENV` | `production` | secure cookies, HSTS, scrypt cost ≥ 2^17 enforced |
| `NODE_VERSION` | `24` | Render's Node runtime |
| `DATABASE_URL` | *secret* | Supabase **session pooler** (IPv4) URL for role `beetlejuice_app`, database `beetlejuice_demo`. No `sslmode` in the URL: node-postgres would let it override the TLS options below. |
| `DATABASE_SSL` | `verify-full` | reject any certificate that does not chain to a trusted root or does not match the host |
| `DATABASE_CA_FILE` | `certs/supabase-root-2021-ca.crt` | Supabase signs with its own root CA; the public certificate is committed (SHA-256 fingerprint `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`, valid to 2031-04-26) |
| `TRUST_PROXY`, `TRUST_PROXY_HOPS` | `true`, `3` | Render puts three proxies in front of a web service. Verified on the live service: with 3 the audit log records the visitor's own address and a forged `X-Forwarded-For` entry is ignored; with 1 or 2 every visitor appeared as the same proxy address, sharing one sign-in limit. |
| `DEMO_MODE` | `true` | see below |
| `MAX_UPLOAD_BYTES`, `MAX_UPLOAD_ROWS` | `1048576`, `5000` | smaller than the defaults, because anyone can upload to the demo |
| `LOG_LEVEL` | `info` | structured JSON logs; cookies, tokens and passwords are redacted |

The app validates all of this at start-up and refuses to start on a bad value (for example `DEMO_MODE=true` against a
database whose name does not end in `_demo`, or a missing CA file).

## Database setup (done once)

The database was created without the Supabase `postgres` password ever being used by the app:

1. `CREATE ROLE beetlejuice_app LOGIN PASSWORD '<SCRAM-SHA-256 verifier>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS CONNECTION LIMIT 20;`
   The password was generated locally and only its SCRAM verifier was sent to Supabase.
2. `CREATE DATABASE beetlejuice_demo OWNER beetlejuice_app;`
3. Migrations run on every start (`npm run migrate`, serialised by an advisory lock, idempotent).

The app role owns only its own database. It is not a superuser, so the audit-log triggers apply to it.

## The public demo (`DEMO_MODE=true`)

* The sign-in page lists three accounts (analyst, supervisor, auditor) with a one-click button each. The shared
  password is published on purpose; the accounts exist only in a database whose name ends in `_demo`.
* Permissions, maker-checker, CSRF and the audit log work exactly as anywhere else. Published accounts are exempt
  from account lockout (their password is public, so lockout would only let anyone lock everyone out); failures are
  still audited and the per-address sign-in limit still applies.
* The synthetic data set is rebuilt at start-up if it is stale, and every 10 minutes the app checks whether 00:00 UTC
  has passed since the last rebuild. A rebuild drops and recreates the schema, re-runs the migrations and loads the
  November sample files through the real services (so the audit log shows how the data arrived). It takes a few
  seconds; the API answers `503 DEMO_REFRESHING` meanwhile and everyone is signed out.
* A scheduled GitHub Actions workflow ([`keepalive.yml`](../.github/workflows/keepalive.yml)) calls the health check
  every three days. Supabase pauses free projects after seven days without activity; the health check wakes the
  Render service, which queries the database.

## Deploying a change

1. Merge to `main` through a pull request (CI must pass).
2. Render rebuilds and restarts the application automatically; the Blueprint redeploys the product site.
3. Check it: `node scripts/smoke-demo.js https://beetlejuice-demo.onrender.com` runs 14 end-to-end checks through
   the public API (headers, anonymous refusal, CSRF, cookie flags, a fresh scenario reconciled to its constructed
   outcome, maker-checker, read-only auditor, audit trail). It refuses to run against anything not in demo mode.

Rolling back: redeploy an earlier deploy from the Render dashboard (Events), or revert the commit on `main`.

## Running your own non-demo deployment

Leave `DEMO_MODE` unset, create real accounts with `npm run user:create`, and use your own database and secrets.
Never reuse the demo password. Everything else above applies unchanged.

## Free-tier limits (stated plainly)

* **Cold starts.** The free web service sleeps after about 15 minutes without traffic; the next request waits for it to
  start (typically well under a minute; the product site says so and is unaffected).
* **Upload evidence on ephemeral disk.** The raw bytes of uploaded files are written to local disk, which a restart
  clears. Their parsed rows, hashes and metadata are in PostgreSQL and persist; nothing in the application reads the
  raw file back, so no feature is affected. A real deployment would use a persistent disk or object storage.
* **Database pausing.** Prevented by the keep-alive workflow; GitHub disables scheduled workflows in repositories
  with no activity for 60 days, after which the project may pause and need restoring from the Supabase dashboard.
* **One instance.** The sign-in rate limiter is in memory, which is correct only for a single instance (the free plan
  runs one).
