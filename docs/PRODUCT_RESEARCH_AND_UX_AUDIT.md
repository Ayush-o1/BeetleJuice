# Product research and UX audit (v1.2.0 → v1.3.0)

Scope: what established financial-operations products show reconciliation teams, how BeetleJuice compares, and
what to change. Research was done on 2026-11-28 from public documentation (sources at the end). The audit was done
on the live demo (https://beetlejuice-demo.onrender.com) in Chrome at 1440 px as a supervisor and at 390 px as an
analyst, on every screen, plus Lighthouse on the live site and app. It builds on the v1.1.0 audit
([refinement/audit.md](refinement/audit.md)), whose fixes are not repeated here.

## 1. Products researched

| Product | What was read | What it teaches |
|---|---|---|
| Modern Treasury | Exception handling / manual reconciliation; Expected Payments; reconciliation rules | Exceptions are two kinds: *expected but never arrived* and *arrived without an expectation*. Manual resolution is a side-by-side screen with the **difference stated at the top** ("in most cases, this will be 0"). Each object records *how* it was reconciled (`automatic` / `manual`). When several candidates fit, nothing is auto-matched. |
| Stripe | Payout reconciliation report; balance report; *Automated reconciliation* guide | A payout is broken down by category into **count, gross, fee, net**. Items not yet settled are reported separately ("ending balance"). Exception queues should say **why each item failed**, route by type (timing, missing, amount, duplicate), have an owner and a target time, and keep the match method on record. |
| Adyen | Settlement details report; batch-level reconciliation | Reconciliation happens at two levels: transaction and **batch**. Per batch: gross credit, commission, net credit, number of transactions; net = gross − commission. Known timing exceptions (weekend sales, unsettled payments) are checked before escalating. |
| Trovata | Only third-party listings were available | No official documentation on matching rules or exception handling could be found, so nothing is taken from it. |

Design references for data presentation: GOV.UK Design System (tables), IBM Carbon (data tables), W3C WCAG 2.2
*Understanding 4.1.3 Status Messages*.

## 2. Patterns worth adopting

1. **Lead with money, not just counts.** Stripe and Adyen summarise in amounts (gross, fees, net; settled vs not yet
   settled). An operator asks "how much is unexplained?" before "how many rows?".
2. **State the difference explicitly** next to the two records (Modern Treasury). BeetleJuice already does this on the
   break page; keep it.
3. **Every exception carries its reason.** BeetleJuice stores a rule id and a sentence for every result: a strength.
4. **Ownership and ageing.** Queues show who is responsible and how long items have waited.
5. **Two levels of reconciliation.** Transaction-level and batch-level are shown separately (BeetleJuice has both).
6. **Tables:** numbers right-aligned in tabular figures, a caption or heading per table, `scope` on headers, density
   choices, skeletons rather than spinners for loading (GOV.UK, Carbon).
7. **Status messages are announced** without moving focus (`role="status"`); errors use `role="alert"` sparingly (WCAG 4.1.3).

Patterns deliberately not adopted: machine-suggested matches with confidence scores (BeetleJuice is deterministic by
design and the brief excludes AI), auto-approval thresholds (would weaken maker-checker), and per-queue SLAs (the demo
has no notion of teams).

## 3. What BeetleJuice already does well

The v1.1.0 audit fixed the structural problems. Still true on the live demo: a clear Work / Data / Governance
navigation; tabular figures, Indian digit grouping and right-aligned amounts; one screen per break with the finding,
the rule, both records side by side and the difference highlighted; real run progress from the database; phone
tables that become labelled cards; dark theme; axe-clean screens. Lighthouse (mobile): site 98 / 100 / 100 / 92,
app sign-in 99 / 100 / 100 / 100 (performance / accessibility / best practices / SEO). No console errors on any screen.

## 4. Problems found on the live demo

| # | Screen | Problem | Why it matters |
|---|---|---|---|
| U1 | Run detail | Only counts: "291 matched of 330", "38 breaks". The money is not broken down: how much was matched, how much is awaiting settlement, how much is at issue, and what the settlement file says about gross, fees and net. | The first question in Stripe's and Adyen's reports is about value. The run summary already stores the totals; they are not shown. |
| U2 | Overview | "Latest completed run" is a list of labels and counts that repeats the run page; it does not say how well that run reconciled. | The home page should answer "how reconciled are we?" in one glance. |
| U3 | Break detail | Maker-checker is implicit. The resolution panel says "Only analysts can propose" but never shows the two-person rule as steps: who proposed, who must decide, and whether *you* may act. | The control is the product's identity, and an auditor or new supervisor should see it, not infer it. |
| U4 | Review queue | No sense of waiting time. | Supervisors triage by age. |
| U5 | Audit log | One undifferentiated list of 50 rows; no day grouping; the "Related" column wraps into "Break #48 ·" / "Run #3"; status changes are only implied by action names. | Auditors read history by day and by state change. |
| U6 | Product site | The navigation has no "Live demo" entry; Lighthouse SEO 92 because the site's `default-src 'none'` CSP blocks Lighthouse's own `robots.txt` fetch (the file itself is valid). | Recruiters look for the demo first; the score is a false negative, but cheap to remove. |
| U7 | Documentation | 15 files in `docs/` with no index; break lifecycle, maker-checker and audit behaviour are spread over the README, `domain-model.md`, `security.md` and `api.md`. | A developer cannot find "how does approval work?" in one place. |

No broken functionality, console errors, accessibility violations or layout overflow were found.

## 5. Design direction

**Evolve the existing visual language rather than replace it.** v1.1.0 introduced a token system (IBM Plex Sans and
Mono, warm paper neutrals, one ink-blue accent, colour reserved for state, light and dark themes) that is already
consistent and accessible. A re-skin would cost risk and give users nothing. The direction is to make the product
read more like a reconciliation instrument:

* **Value first.** Every run and the overview show where the money sits, using amounts the engine already computed.
* **Controls made visible.** Maker-checker is drawn as two named steps with the actual people, times and outcome.
* **History you can read by day and by state.** The audit log groups by date and states status changes.
* **Same restraint.** No decorative charts: proportional bars only where they compare parts of one total, with the
  numbers printed beside them and a table equivalent for assistive technology.

The design system is written down in [design-system.md](design-system.md).

## 6. Accessibility and financial-data presentation

* Amounts: tabular figures, right-aligned, Indian grouping, a real minus sign, sign shown for differences.
  Colour never carries meaning alone: every state has text, and difference rows are labelled.
* Composition bars are `aria-hidden`; the same figures are in a table with a caption.
* Status changes (toasts, filter results) already use `role="status"`; keep that for new messages.
* Keep 24 px minimum targets, focus not obscured, and reduced-motion support (all tested since v1.1.0).

## Sources

* Modern Treasury: [Exception handling, manual reconciliation](https://docs.moderntreasury.com/payments/docs/exception-handling-manual-reconciliation) ·
  [Expected Payments object](https://docs.moderntreasury.com/platform/reference/expected-payment-object) ·
  [Defining reconciliation rules](https://docs.moderntreasury.com/payments/docs/defining-reconciliation-rules)
* Stripe: [Payout reconciliation report](https://docs.stripe.com/reports/payout-reconciliation) ·
  [Balance report](https://docs.stripe.com/reports/balance) ·
  [Automated reconciliation](https://stripe.com/resources/more/automated-reconciliation)
* Adyen: [Batch-level settlement reconciliation](https://docs.adyen.com/reporting/settlement-reconciliation/batch-level) ·
  [Settlement details report](https://docs.adyen.com/reporting/settlement-reconciliation/transaction-level/settlement-details-report)
* Trovata: [G2 feature listing](https://www.g2.com/products/trovata-trovata/features) (third party; not relied on)
* [GOV.UK Design System: Table](https://design-system.service.gov.uk/components/table/) ·
  [IBM Carbon: Data table usage](https://carbondesignsystem.com/components/data-table/usage/) ·
  [WCAG 2.2 Understanding 4.1.3 Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)
