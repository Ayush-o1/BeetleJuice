'use strict';

/**
 * Rebuilds a DISPOSABLE development database: drops the public schema, re-runs every migration,
 * seeds the demo users and (with --load-sample) ingests the demo files, runs a reconciliation and
 * leaves a few proposals in different states.
 *
 *   npm run demo:reset -- --yes [--load-sample] [--scenario <name> [--size small|normal|large|xl] [--seed N]]
 *
 * --load-sample alone loads the original November demo files. With --scenario it loads that generated scenario
 * instead (see docs/data-scenarios.md); the sample proposals are only created for the original demo files.
 *
 * This is destructive by design, so it has four independent guards. It refuses to run unless:
 *   1. NODE_ENV is not "production";
 *   2. ALLOW_DEMO_RESET=true is set explicitly;
 *   3. the database name ends in _dev, _demo or _test;
 *   4. --yes is passed on the command line.
 */
require('../src/load-env');
const fs = require('node:fs');
const { loadConfig } = require('../src/config');
const { buildContext } = require('../src/context');
const { migrate } = require('../src/db/migrate');
const users = require('../src/modules/users/user.repo');
const sources = require('../src/modules/sources/source.service');
const runs = require('../src/modules/runs/run.service');
const { createWorker } = require('../src/modules/runs/run.worker');
const { DEMO_PASSWORD } = require('../src/modules/demo/demo-users');
const { seedUsers, loadSample } = require('../src/modules/demo/demo.seed');

function refuse(reason) {
  console.error(`Refusing to reset: ${reason}`);
  process.exit(1);
}

(async () => {
  const config = loadConfig();
  const dbName = decodeURIComponent(new URL(config.databaseUrl).pathname.slice(1));
  if (config.isProduction || process.env.NODE_ENV === 'production') refuse('NODE_ENV is production.');
  if (process.env.ALLOW_DEMO_RESET !== 'true') refuse('set ALLOW_DEMO_RESET=true to confirm this is a throwaway environment.');
  if (!/_(dev|demo|test)$/.test(dbName)) refuse(`database "${dbName}" does not end in _dev, _demo or _test.`);
  if (!process.argv.includes('--yes')) refuse(`this will DROP all data in "${dbName}". Re-run with --yes to proceed.`);

  const ctx = buildContext(config);
  const { pool } = ctx;
  try {
    console.log(`Resetting database "${dbName}"…`);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await migrate(pool, { log: (m) => console.log(`  ${m}`) });
    fs.rmSync(config.uploadDir, { recursive: true, force: true });

    const n = await seedUsers(ctx);
    console.log(`Seeded ${n} demo users (password: ${DEMO_PASSWORD}).`);

    if (argValue('scenario')) await loadScenario(ctx, argValue('scenario'));
    else if (process.argv.includes('--load-sample')) await loadSample(ctx, { log: console.log });
  } finally {
    await pool.end();
  }
})().catch((err) => { console.error(err); process.exit(1); });

const argValue = (name) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; };

async function loadScenario(ctx, name) {
  const { generateScenario } = require('./lib/scenario-library');
  const size = argValue('size') || 'normal';
  const g = generateScenario(name, { size, seed: argValue('seed') ? Number(argValue('seed')) : undefined });
  const analyst = { user: await users.findByUsername(ctx.pool, 'analyst'), ip: null, requestId: 'demo-reset' };
  const l = await sources.ingest(ctx, analyst, { kind: 'ledger', filename: `${name}-${size}-ledger.csv`, buffer: Buffer.from(g.ledgerCsv) });
  const s = await sources.ingest(ctx, analyst, { kind: 'settlement', filename: `${name}-${size}-settlement.csv`, buffer: Buffer.from(g.settlementCsv) });
  const run = await runs.createRun(ctx, analyst, { ledgerFileId: l.file.id, settlementFileId: s.file.id, asOfDate: g.expected.asOfDate });
  await createWorker(ctx).processNext();
  console.log(`Loaded scenario "${name}" (${size}) and completed run #${run.id}: expect ${g.expected.transactions.matched} matched, ${g.expected.transactions.pending} pending, ${g.expected.totalBreaks} breaks.`);
}
