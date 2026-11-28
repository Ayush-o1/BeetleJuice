# Changelog

## v1.3.0 — 2026-11-28

Product experience, driven by research of comparable products and an audit of the live demo
([docs/PRODUCT_RESEARCH_AND_UX_AUDIT.md](docs/PRODUCT_RESEARCH_AND_UX_AUDIT.md), plan in
[docs/PRODUCT_IMPROVEMENT_PLAN.md](docs/PRODUCT_IMPROVEMENT_PLAN.md)). Engine rules, permissions, maker-checker
triggers and audit behaviour are unchanged.

**Application**
* **Reconciliation position** on run detail and the overview: match rate and value by outcome (matched, awaiting
  settlement, transaction and batch breaks) beside the processor file's gross, fees, net of fees and declared batch
  payouts. `GET /api/runs/:id` and `GET /api/overview` add `valueByOutcome`, summed from stored results; amounts with
  different meanings are never added together.
* **Two-person control** on the break page: Maker (analyst proposes) and Checker (another person decides) as steps
  with real names, times and outcome, plus what the viewer's role may do.
* **Review queue** shows how long each pending proposal has waited.
* **Audit log** grouped by IST day; each state-changing action states its status change (only transitions the
  database triggers allow); related links have 24 px targets.

**Fixed:** loading placeholders carried `aria-label` on a plain `<div>` (not allowed, so screen readers ignored it); they are now `role="status"` regions announcing "Loading…". Found by running axe against the live demo while a table was still loading; a test now does the same.

**Website:** a Live demo entry in the navigation, the new capabilities, refreshed screenshots, `connect-src 'self'`.

**Documentation:** `docs/README.md` index, `docs/workflow.md` (break lifecycle, maker-checker and audit with where each
rule is enforced), `docs/design-system.md`, the research and the plan.

**Tests:** 231 → 241 (117 unit, 83 integration, 41 browser): value by outcome against stored results, the engine
summary and constructed ground truth; the new screens per role and state; axe on them in both themes on desktop and
phone.

## v1.2.0 — 2026-11-28

Public deployment. The application, engine and workflow rules are unchanged apart from the fixes listed.

**Deployment**
* Live demo on Render (web service with the in-process worker) and Supabase PostgreSQL 17, both on free plans; product
  site on a Render static site. Configuration, setup and limits in [docs/deployment.md](docs/deployment.md).
* `DATABASE_SSL=verify-full` with `DATABASE_CA_FILE` pins a provider's private root CA (Supabase's is in `certs/`).
  There is no unverified TLS mode.
* `DEMO_MODE`: one-click demo accounts on the sign-in page, a "Public demo" badge, and a daily rebuild of the
  synthetic data set at 00:00 UTC through the real services (migration 0007 adds `demo_state`). Refused unless the
  database name ends in `_demo`. The API answers `503 DEMO_REFRESHING` during a rebuild.
* `TRUST_PROXY_HOPS` (Render: 3, verified on the live service).
* `scripts/smoke-demo.js`: 14 end-to-end checks against a deployed demo through its public API.
* `.github/workflows/keepalive.yml`: health check every three days so the free database is never paused.

**Website**
* `site/`: a static product site (no JavaScript, strict CSP) with real screenshots, the verified sample-run figures,
  an architecture diagram drawn from the code, and links to the documentation.

**Fixed**
* Security (since v1.0.0): unset boolean settings were read as the truthy string `'false'` (zod 4 `.default()` on a
  transformed schema), so an unset `TRUST_PROXY` meant "trust `X-Forwarded-For`" and a client could pick its own
  address to step around the per-IP sign-in limit.
* Below 900 px the sign-in page hid its only `<h1>`; it now keeps a compact brand band.

**Tests:** 218 → 231 (117 unit, 80 integration, 34 browser): configuration and TLS options, demo mode (lockout
exemption only for published accounts, daily rebuild, refusal without demo mode, maintenance gate), proxy hops, and
the demo sign-in page in Chrome (axe in both themes, desktop and phone).

## v1.1.0 — 2026-11-08 

Product refinement of v1.0.0, driven by an audit of the running application ([docs/refinement/audit.md](docs/refinement/audit.md)).
Behaviour of the reconciliation engine, the workflow rules and the schema constraints is unchanged (engine version stays 1.0.0).

**Product**
* **Dark theme** with a *Display* menu (match system / light / dark, and row density). Every colour is now a design token; the theme is resolved before first paint (no flash).
* **Break investigation:** previous/next through the list you came from (`[` and `]`), a breadcrumb that keeps your filters, and per-type "what to check" guidance.
* **Find a reference** (`/`): everything known about a reference, matched or not, and how each run classified it (`GET /api/trace`, migration 0006 adds the indexes).
* **Overview:** break ageing buckets that link into the filtered queue, recent activity, and failed runs surfaced even after a good run.
* **Audit log reads as sentences** with display names; raw action code and JSON stay as technical detail; opt-in "hide sign-in activity" filter.
* **Upload:** real byte progress, downloadable starter templates (proven valid by a test), clearer pre-checks.
* **Phones:** tables become labelled cards instead of clipping columns; top-bar search fits.

**Accessibility fixes** (found by axe-core and keyboard testing): run progress is a proper list; secondary-text contrast; one tab stop per table row instead of two; links in running text underlined;
login page landmark and working skip link; focus stays under the skip link on first load; 24 px minimum target sizes; focus scrolled clear of the sticky bar.

**Data and tests**
* **Scenario library:** ten deterministic scenarios at four sizes with expected outcomes *constructed* at generation time ([docs/data-scenarios.md](docs/data-scenarios.md)); `npm run demo:scenarios`, `demo:reset --scenario`.
* Tests grew from 99 to 218: engine vs constructed truth and invariants over generated data, money/rounding/CSV edge cases, migrations on an empty database, end-to-end HTTP for every scenario, and three browser suites (journey, workflows, accessibility).
* `npm run bench` now also times the HTTP API and (`--browser`) Chrome rendering; [docs/performance.md](docs/performance.md) re-measured.
* New dev dependency: `axe-core`.

**Fixed:** the "Skip to content" link replaced the page with "Page not found" (the hash router read `#main` as a route; present since v1.0.0); the router no longer takes focus back from a control the user already reached in a slowly loading view; pagination wrote `page=1` into the URL; "From run #1 ·" dangling separator on batch breaks; the review queue's action column was clipped at 1440 px.

**Documentation:** README rewritten around real screenshots (`npm run screenshots`), research notes, troubleshooting, ADRs 0012–0015, PR template.

## v1.0.0 — 2026-11-08

First complete release.

**Product**
* CSV ingestion for internal ledger and processor settlement exports with row-level error reports,
  SHA-256 duplicate-file rejection and content-addressed storage.
* Deterministic multi-pass reconciliation engine (R01–R09) with batch payout and fee-variance checks, an
  ambiguity guard, settlement windows and an explicit as-of date.
* Durable background runs (PostgreSQL queue, leases, retries, crash recovery) with live status in the UI.
* Break queue (filters, sorting, ageing, CSV export) and break detail with both source records and timeline.
* Maker-checker resolution workflow with optimistic version checks, row locking and database backstops.
* Append-only audit log, versioned settings, three roles enforced server-side.
* Vanilla-JS interface: overview, sources and upload report, runs, run detail, break queue/detail, review queue,
  audit log, settings; responsive, keyboard accessible, reduced-motion aware.

**Engineering**
* PostgreSQL schema with constraints, partial unique indexes and triggers; forward-only checksummed migrations.
* 99 automated tests: unit, integration (real PostgreSQL) and Chrome end-to-end.
* Deterministic synthetic data generator with constructed ground truth; guarded demo reset script.
* GitHub Actions workflow running lint and the full suite against PostgreSQL.

**Known limitations** — see the README and [docs/security.md](docs/security.md).
