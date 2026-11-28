'use strict';

const { migrate } = require('../../db/migrate');
const { seedUsers, loadSample } = require('./demo.seed');

/*
 * Public demo (DEMO_MODE=true). The demo publishes its accounts, so anything a visitor does is undone by rebuilding
 * the synthetic data set once a day (at the first check after 00:00 UTC). The rebuild drops and recreates the schema,
 * so it is fenced three ways: demo mode must be on, the database name must end in _demo (or _test for the test suite;
 * loadConfig enforces the same rule at startup), and an advisory lock keeps two processes from rebuilding at once.
 */

const RESET_LOCK_KEY = 727_002;

/** The most recent 00:00 UTC at or before `now`. */
function resetBoundary(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}
function nextReset(now = new Date()) {
  return new Date(resetBoundary(now).getTime() + 86_400_000);
}

function assertDemoDatabase(config) {
  if (!config.demoMode) throw new Error('Refusing to rebuild the demo: DEMO_MODE is not enabled.');
  if (!/_(demo|test)$/.test(config.databaseName)) throw new Error(`Refusing to rebuild the demo: database "${config.databaseName}" does not end in _demo.`);
}

/** True when the data set has never been built, or was last built before the latest 00:00 UTC. */
async function isStale(pool, now = new Date()) {
  const exists = (await pool.query("SELECT to_regclass('public.demo_state') IS NOT NULL AS ok")).rows[0].ok;
  if (!exists) return true;
  const row = (await pool.query('SELECT last_reset_at FROM demo_state WHERE id = 1')).rows[0];
  return !row || new Date(row.last_reset_at) < resetBoundary(now);
}

/**
 * Drops and rebuilds the schema, seeds the demo accounts and loads the sample data through the real services.
 * Returns false (and does nothing) if another process holds the rebuild lock.
 */
async function rebuild(ctx, { log = () => {} } = {}) {
  assertDemoDatabase(ctx.config);
  const lock = await ctx.pool.connect();
  try {
    if (!(await lock.query('SELECT pg_try_advisory_lock($1) AS ok', [RESET_LOCK_KEY])).rows[0].ok) return false;
    try {
      ctx.maintenance.active = true;
      await ctx.pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
      await migrate(ctx.pool);
      await seedUsers(ctx);
      await loadSample(ctx, { log });
      await ctx.pool.query('INSERT INTO demo_state (id, last_reset_at) VALUES (1, now())');
      log('Demo data set rebuilt.');
      return true;
    } finally {
      ctx.maintenance.active = false;
      await lock.query('SELECT pg_advisory_unlock($1)', [RESET_LOCK_KEY]).catch(() => {});
    }
  } finally {
    lock.release();
  }
}

/** Rebuilds when stale. Pauses the in-process worker around the rebuild so it never sees a half-built schema. */
async function ensureFresh(ctx, { worker, now = new Date() } = {}) {
  if (!(await isStale(ctx.pool, now))) return false;
  await worker?.stop();
  try {
    return await rebuild(ctx, { log: (m) => ctx.logger.info(m) });
  } finally {
    worker?.start();
  }
}

/** Public information the sign-in page shows in demo mode. Nothing here is secret. */
function publicInfo(now = new Date()) {
  const { DEMO_PASSWORD } = require('./demo-users');
  return {
    password: DEMO_PASSWORD,
    accounts: [
      { username: 'analyst', role: 'analyst', summary: 'Uploads files, starts runs, investigates breaks and proposes resolutions.' },
      { username: 'supervisor', role: 'supervisor', summary: 'Approves or rejects proposals. Cannot decide on their own.' },
      { username: 'auditor', role: 'auditor', summary: 'Read-only access to everything, including the audit log.' },
    ],
    resetsDailyAt: '00:00 UTC',
    nextResetAt: nextReset(now).toISOString(),
  };
}

module.exports = { ensureFresh, rebuild, isStale, publicInfo, resetBoundary, nextReset, assertDemoDatabase };
