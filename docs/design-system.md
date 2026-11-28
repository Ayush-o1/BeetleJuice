# Design system

The rules behind BeetleJuice's interface. The tokens live in [`public/css/tokens.css`](../public/css/tokens.css)
(light and dark), the components in `public/css/components.css` and `public/js/ui.js`. The product site (`site/`)
uses the same type, palette and restraint.

## Principles

1. **Value before volume.** Show where the money sits before showing how many rows there are. Amounts that mean
   different things (a matched amount, an amount at issue) sit side by side; they are never added into a fake total.
2. **Every figure is traceable.** Numbers come from the API, which reads stored data. No illustrative or rounded-up
   figures; percentages are rounded *down* so a run is never shown as 100% when it is not.
3. **Controls are visible.** Who may act, who must act next and who already did is shown in words, with names and
   times (the two-person control on the break page, the status changes in the audit log).
4. **Colour means state, never decoration.** One ink-blue accent for navigation and the primary action; green, amber,
   red and blue only for ok, waiting, problem and information. Every coloured state also has text.
5. **Quiet by default.** No gradients, shadows only on things that float (dialogs, menus), 120–180 ms transitions
   that switch off under `prefers-reduced-motion`.

## Type

| Use | Token | Notes |
|---|---|---|
| Body, labels | `--font-sans` IBM Plex Sans, `--fs-md` 14 px | Tabular figures everywhere (`font-feature-settings: 'tnum'`) |
| Identifiers | `--font-mono` IBM Plex Mono | References, record ids, action codes, hashes: never truncated without a way to see them whole |
| Scale | 12 / 13 / 14 / 16 / 20 / 26 px (`--fs-xs` … `--fs-2xl`) | Page titles 20, headline figures 26 |

Fonts are self-hosted (SIL Open Font License), so the strict CSP needs no third-party origin.

## Colour

| Role | Light | Dark | Used for |
|---|---|---|---|
| Canvas / surface | `#F5F3EE` / `#FFFFFF` | `#101319` / `#181C24` | Warm paper neutrals, cool in dark mode |
| Ink / secondary / tertiary | `#1C2230` / `#4F596B` / `#5C6475` | `#E6E9F0` / `#A9B0BF` / `#8C94A5` | All text pairs meet 4.5:1 on their surfaces |
| Accent | `#2C3E7B` | `#9FB2F7` (text), `#4A62C9` (fills) | Links, current navigation, the primary button |
| ok / warn / bad / info | `--ok`, `--warn`, `--bad`, `--info` with `-bg` and `-border` | per theme | Matched, waiting, problem, information |

## Numbers and money

* Money is stored as integer paise and formatted only at the edge (`formatPaise`): `₹` symbol, Indian digit grouping
  (`₹1,24,324.42`), two decimals, a real minus sign (`−₹75.00`), and an explicit `+` where a difference is shown.
* Right-aligned in tables, tabular figures, `white-space: nowrap`.
* Dates: `08 Nov 2026`; timestamps: `28 Nov 2026 17:14 IST`. Business dates are in IST; the time zone is printed.
* Ages are whole days (`24d`) from the break's reference date; "age at run" is frozen when the run executed.

## Status vocabulary

| Object | States (database values → label) |
|---|---|
| Run | `queued` Queued · `running` Running · `completed` Completed · `failed` Failed |
| Break | `open` Open · `pending_review` Awaiting review · `resolved` Resolved |
| Proposal | `pending` Awaiting review · `approved` Approved · `rejected` Rejected |
| Result | Matched · Awaiting settlement · Break |

Badges are text first; the dot before the text repeats the colour, it is never the only signal.

## Components

| Component | Where | Rules |
|---|---|---|
| Figures strip | Overview, run, break | Up to five headline numbers with a one-line explanation each |
| Reconciliation position | Run detail, overview | Match-rate meter (count-based) plus captioned tables: transactions by outcome (count, amount) and the processor file (gross, fees, net of fees, declared payouts). Footnote states the amounts are not a total. |
| Two-person control | Break detail | Ordered list of two steps, *Maker: analyst proposes* and *Checker: another person decides*, each done / current / not reached with names and times, then "Your part" for the viewer's role |
| Data table | Every list | Semantic table with caption and `scope`; one tab stop per row (the link); sortable headers are buttons; becomes labelled cards below 640 px; density comfortable 40 px or compact 32 px rows |
| Audit row | Audit log | Date shown on the first event of each IST day, time on the rest; sentence, then the status change (`Break status: open → awaiting review`) when the action changes state, then the action code |
| Dialog | Approve, reject, submit | Native `<dialog>`, focus trapped, states the consequence ("A resolved break cannot be changed") |
| Proportional bars | Breaks by type, ageing | Numbers printed beside the bar; the bar is never the only carrier of the value |

## Layout and spacing

Spacing steps 4 / 8 / 12 / 16 / 24 / 32 / 48 px (`--sp-1` … `--sp-7`); radius 4 px (6 px for panels); a 232 px sidebar
that becomes a drawer below 900 px; two-column content grids collapse to one column below 1100 px; no horizontal page scroll at
390 px (tested).

## Accessibility rules (tested)

WCAG 2.2 AA: contrast 4.5:1 for text, 24 px minimum targets, focus never hidden under the sticky bar, skip link,
landmarks, one `<h1>` per page, status messages in `role="status"`, reduced motion honoured. Checked by axe-core in
both themes on desktop and phone (see [testing.md](testing.md)). Not tested with a screen reader.
