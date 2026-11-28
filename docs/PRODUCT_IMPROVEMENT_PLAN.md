# Product improvement plan (v1.3.0)

Derived from [PRODUCT_RESEARCH_AND_UX_AUDIT.md](PRODUCT_RESEARCH_AND_UX_AUDIT.md). Branch:
`feat/beetlejuice-product-experience`. Engine rules, permissions, maker-checker triggers and audit behaviour do not
change; every new figure comes from data the application already stores.

| Phase | Objective | Problem (audit ref.) | Solution | Files | Acceptance and tests | Risks | Status |
|---|---|---|---|---|---|---|---|
| 0 | Research and audit | No record of how comparable products present reconciliation | Research Modern Treasury, Stripe, Adyen; audit every live screen; Lighthouse baseline | `docs/PRODUCT_RESEARCH_AND_UX_AUDIT.md` | Findings cite sources; every problem observed on the live demo | Over-researching | Done |
| 1 | Information hierarchy | Counts before value (U1, U2); controls implicit (U3) | Overview and run pages lead with value by outcome; break page shows the control steps | this plan | Each page answers its first question above the fold | Crowding | Done |
| 2 | Design system | Tokens exist but the rules are undocumented | Write down principles, tokens, numeric and status conventions, components | `docs/design-system.md` | Every rule maps to an existing token or component | Drift between doc and CSS | Done |
| 3 | Public site | No "Live demo" in navigation; Lighthouse SEO false negative (U6) | Demo link in nav, `connect-src 'self'`, refreshed screenshots | `site/` | Site axe-clean, all links 200, no console errors | Stale screenshots | Done |
| 4 | Application: value and controls | U1, U2, U3 | `GET /api/runs/:id` adds `valueByOutcome` from stored results; run page and overview show a reconciliation position; break page shows a maker-checker panel | `src/modules/runs`, `src/modules/overview`, `public/js/views/{runs,overview,breaks}.js`, CSS | Figures equal sums over `match_results` (integration test); panel states for each role and proposal state (browser test) | Misleading arithmetic (amounts are absolute values; matched + pending + at issue is **not** presented as a total) | Done |
| 5 | Review and audit workflows | U4, U5 | Review queue shows time waiting; audit log grouped by day, status changes stated, related links tidy | `public/js/views/{review,audit}.js`, `audit-text.js` | Status changes derived only from the state machine; browser tests | Inventing state the data does not support | Done |
| 6 | Documentation | U7 | `docs/README.md` index; `docs/workflow.md` for break lifecycle, maker-checker and audit; README links | `docs/`, `README.md` | Every claim traceable to code or a test; no duplicated explanations | Duplication | Done |
| 7 | Security, accessibility, performance | Regressions from new UI | axe on new panels in both themes and on a phone; Lighthouse after | tests | 0 axe violations; Lighthouse not lower than baseline | — | Done |
| 8 | Integration | — | Full suite; smoke test of the deployed demo | — | `npm test` all passing, 0 skipped; smoke 14/14 | Flaky browser timing | Done |
| 9 | Release | — | PR, CI, merge, deploy, verify, screenshots, v1.3.0 | GitHub, Render | CI green on `main`; production smoke passes | — | Done |

## Verification (2026-11-28, production `main` at 0e54a89)

* `npm test`: 241/241, 0 skipped, locally and in CI (run 46153846320). Browser suites 40/40 under CPU load.
* Production smoke test (`scripts/smoke-demo.js`): 14/14.
* Live browser checks of the overview, run, break, review and audit screens at 1440 px light and 390 px dark: no axe
  violations, no console errors, no horizontal overflow. The first pass found one pre-existing defect (the loading
  placeholder's prohibited `aria-label`), fixed in PR #8 with a test that runs axe during loading.
* Lighthouse (mobile emulation), before → after:

  | Page | Performance | Accessibility | Best practices | SEO |
  |---|---|---|---|---|
  | Product site | 98 → 99 | 100 → 100 | 100 → 100 | 92 → 100 |
  | Demo sign-in | 99 → 99 (three runs: 91, 99, 99; the 91 had a slow first byte) | 100 → 100 | 100 → 100 | 100 → 100 |

  Demo page weight 166 → 171 KiB.

