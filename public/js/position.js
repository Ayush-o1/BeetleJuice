// "Reconciliation position": where the money in one completed run sits, from GET /api/runs/:id (valueByOutcome) and the
// run summary. Every figure is computed by the server from stored results; nothing here adds amounts together, because
// a matched amount, a pending amount and an amount at issue mean different things.
import { h } from './dom.js';
import { formatInt, formatPaise } from './format.js';

const pct = (n, d) => (d ? `${(Math.floor((n / d) * 1000) / 10).toFixed(1)}%` : '—');   // floor: never round up to 100%

function meter(matched, total) {
  const fill = h('span', { class: 'meter-fill' });
  requestAnimationFrame(() => { fill.style.width = `${total ? (matched / total) * 100 : 0}%`; });
  return h('div', { class: 'meter' },
    h('div', { class: 'meter-head' }, h('span', { class: 'meter-value' }, pct(matched, total)), h('span', { class: 'meter-label' }, `of ledger entries matched (${formatInt(matched)} of ${formatInt(total)})`)),
    h('span', { class: 'meter-track', 'aria-hidden': 'true' }, fill));
}

const row = (label, count, amount, note, cls = '') => h('tr', { class: cls },
  h('th', { scope: 'row' }, label, note && h('span', { class: 'cell-sub' }, note)),
  h('td', { class: 'num' }, count === null ? '' : formatInt(count)),
  h('td', { class: 'num' }, amount));

/** Full panel for run detail; `compact` drops the settlement side for the overview. */
export function positionPanel(run, { compact = false } = {}) {
  const s = run.summary;
  const v = run.valueByOutcome;
  if (!s || !v) return null;
  const net = s.settlementGrossPaise - s.settlementFeesPaise;
  const declared = v.declaredBatches;
  const ledgerTable = h('table', { class: 'pos-table' },
    h('caption', null, 'Transactions'),
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Outcome'), h('th', { scope: 'col', class: 'num' }, 'Count'), h('th', { scope: 'col', class: 'num' }, 'Amount'))),
    h('tbody', null,
      row('Matched', v.matched.count, formatPaise(v.matched.paise), 'ledger amount', 'is-ok'),
      row('Awaiting settlement', v.pending.count, formatPaise(v.pending.paise), 'still inside the settlement window', v.pending.count ? 'is-warn' : ''),
      row('Transaction breaks', v.breaks.count, formatPaise(v.breaks.paise), 'amount at issue', v.breaks.count ? 'is-bad' : ''),
      !compact && row('Batch breaks', v.batchBreaks.count, formatPaise(v.batchBreaks.paise), `amount at issue · ${formatInt(v.batchesMatched)} of ${formatInt(declared.count)} batches reconciled`, v.batchBreaks.count ? 'is-bad' : '')));

  const settlementTable = !compact && h('table', { class: 'pos-table' },
    h('caption', null, 'Processor settlement file'),
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Figure'), h('th', { scope: 'col', class: 'num' }, 'Lines'), h('th', { scope: 'col', class: 'num' }, 'Amount'))),
    h('tbody', null,
      row('Gross', s.inputs.settlementLines, formatPaise(s.settlementGrossPaise), 'sum of settlement lines'),
      row('Fees', null, formatPaise(-s.settlementFeesPaise), 'charged by the processor'),
      row('Net of fees', null, formatPaise(net), 'gross less fees', 'is-total'),
      row('Declared payouts', declared.count, formatPaise(declared.payoutPaise), `${formatInt(declared.count)} batch summary ${declared.count === 1 ? 'row' : 'rows'} in the file`)));

  return h('div', { class: `position${compact ? ' compact' : ''}` },
    meter(v.matched.count, s.inputs.ledgerEntries),
    h('div', { class: 'position-tables' }, ledgerTable, settlementTable),
    h('p', { class: 'hint' }, compact
      ? 'Amounts are shown side by side, not added: matched and pending amounts are ledger amounts; breaks show the amount at issue.'
      : `Amounts are shown side by side, not added: matched and pending amounts are ledger amounts; breaks show the amount at issue. Ledger total for this run: ${formatPaise(s.ledgerTotalPaise)} across ${formatInt(s.inputs.ledgerEntries)} entries.`));
}
