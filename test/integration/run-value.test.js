'use strict';
/** The value-by-outcome figures on run detail and the overview are sums of stored results, consistent with the engine's own summary. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('../helpers/app');
const { loadScenario } = require('../helpers/browser');

for (const scenario of ['break-storm', 'multi-batch']) {
  test(`value by outcome agrees with the stored results and the engine summary (${scenario})`, async () => {
    const app = await startTestApp();
    const worker = app.worker(); worker.start();
    try {
      const analyst = await app.as('analyst');
      const { g, runId } = await loadScenario(analyst, scenario, 'normal');
      const run = (await analyst.get(`/api/runs/${runId}`)).body.data;
      const v = run.valueByOutcome;
      const s = run.summary;

      const sums = (await app.pool.query(`SELECT scope, outcome, count(*)::int AS n, sum(impact_paise)::bigint AS p FROM match_results WHERE run_id = $1 GROUP BY 1, 2`, [runId])).rows;
      const get = (scope, outcome) => sums.find((r) => r.scope === scope && r.outcome === outcome) || { n: 0, p: 0 };
      assert.deepEqual(v.matched, { count: get('TRANSACTION', 'MATCHED').n, paise: Number(get('TRANSACTION', 'MATCHED').p) });
      assert.equal(v.matched.count, s.matched);
      assert.equal(v.matched.count, g.expected.transactions.matched, 'and with the constructed ground truth');
      assert.deepEqual(v.pending, { count: s.pending, paise: s.pendingPaise });
      assert.equal(v.breaks.count, s.breaks);
      assert.equal(v.breaks.paise + v.batchBreaks.paise, s.breakImpactPaise, 'transaction + batch amounts at issue = the summary figure');
      assert.equal(v.batchBreaks.count, s.batchesBroken);
      assert.equal(v.batchesMatched, s.batchesMatched);

      const declared = (await app.pool.query(`SELECT count(*)::int AS n, sum(declared_payout_paise)::bigint AS p, sum(declared_gross_paise)::bigint AS gr, sum(declared_fee_paise)::bigint AS f
        FROM settlement_batches WHERE source_file_id = $1`, [run.settlementFileId])).rows[0];
      assert.deepEqual(v.declaredBatches, { count: declared.n, grossPaise: Number(declared.gr), feesPaise: Number(declared.f), payoutPaise: Number(declared.p) });
      assert.equal(v.declaredBatches.count, g.expected.batches.total);

      const overview = (await analyst.get('/api/overview')).body.data;
      assert.equal(overview.latestRun.id, runId);
      assert.deepEqual(overview.latestRun.valueByOutcome, v, 'overview shows the same figures for the latest run');
      assert.equal(overview.latestRun.settlementFileId, undefined, 'no internal ids leak into the overview');
    } finally { await worker.stop(); await app.close(); }
  });
}

test('a run that has not completed carries no value figures', async () => {
  const app = await startTestApp();
  try {
    const analyst = await app.as('analyst');
    const { generateScenario } = require('../../scripts/lib/scenario-library');
    const g = generateScenario('clean-day', { size: 'small' });
    const l = await analyst.upload('ledger', 'l.csv', g.ledgerCsv); const s = await analyst.upload('settlement', 's.csv', g.settlementCsv);
    const r = await analyst.post('/api/runs', { ledgerFileId: l.body.data.file.id, settlementFileId: s.body.data.file.id, asOfDate: g.expected.asOfDate });
    const run = (await analyst.get(`/api/runs/${r.body.data.id}`)).body.data;
    assert.equal(run.status, 'queued');
    assert.equal(run.valueByOutcome, undefined);
  } finally { await app.close(); }
});
