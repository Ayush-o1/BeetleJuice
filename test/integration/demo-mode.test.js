'use strict';
/**
 * Public demo mode (DEMO_MODE=true): the published accounts, the lockout exemption that applies only to them, the
 * daily rebuild and its guards, and the maintenance gate during a rebuild.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('../helpers/app');
const demo = require('../../src/modules/demo/demo.service');
const { DEMO_PASSWORD } = require('../../src/modules/demo/demo-users');

test('outside demo mode the demo endpoint offers nothing and accounts still lock', async () => {
  const app = await startTestApp();
  try {
    const r = await app.client().get('/api/demo');
    assert.equal(r.status, 200);
    assert.equal(r.body.data, null, 'no accounts or password outside demo mode');
    const c = app.client();
    for (let i = 0; i < 5; i++) assert.equal((await c.login('analyst', 'wrong-password-1')).status, 401);
    assert.equal((await c.login('analyst')).status, 401, 'locked after five failures');
  } finally { await app.close(); }
});

test('demo mode: published accounts are listed; they cannot be locked out, other accounts still can', async () => {
  const app = await startTestApp({ DEMO_MODE: 'true' });
  try {
    const info = await app.client().get('/api/demo');
    assert.equal(info.status, 200);
    assert.equal(info.body.data.password, DEMO_PASSWORD);
    assert.deepEqual(info.body.data.accounts.map((a) => a.username), ['analyst', 'supervisor', 'auditor']);
    assert.equal(info.headers.get('cache-control'), 'no-store');

    const c = app.client();
    for (let i = 0; i < 7; i++) assert.equal((await c.login('analyst', 'wrong-password-1')).status, 401);
    assert.equal((await c.login('analyst')).status, 200, 'a published demo account is never locked');
    const failures = (await app.pool.query("SELECT count(*)::int AS n FROM audit_events WHERE action = 'auth.login_failed' AND context->>'reason' = 'bad_password'")).rows[0].n;
    assert.equal(failures, 7, 'every failure is still audited');

    // a user that is not a published demo account keeps the normal lockout
    await app.pool.query("UPDATE users SET username = 'ops.lead' WHERE username = 'supervisor2'");
    const d = app.client();
    for (let i = 0; i < 5; i++) await d.login('ops.lead', 'wrong-password-1');
    assert.equal((await d.login('ops.lead')).status, 401);
  } finally { await app.close(); }
});

test('demo mode: the rebuild produces the sample data set once a day and the API pauses while it runs', async () => {
  const app = await startTestApp({ DEMO_MODE: 'true' });
  try {
    await app.pool.query('DELETE FROM demo_state');
    assert.equal(await demo.isStale(app.pool), true, 'never built');
    assert.equal(await demo.ensureFresh(app.ctx), true);
    assert.equal(await demo.isStale(app.pool), false);
    assert.equal(await demo.ensureFresh(app.ctx), false, 'not rebuilt twice on the same day');

    const q = async (sql) => (await app.pool.query(sql)).rows[0];
    assert.equal((await q('SELECT count(*)::int AS n FROM users')).n, 5);
    assert.equal((await q("SELECT count(*)::int AS n FROM reconciliation_runs WHERE status = 'completed'")).n, 1);
    assert.ok((await q('SELECT count(*)::int AS n FROM breaks')).n > 0);
    assert.deepEqual((await app.pool.query('SELECT status, count(*)::int AS n FROM resolution_proposals GROUP BY status ORDER BY status')).rows,
      [{ status: 'approved', n: 1 }, { status: 'pending', n: 2 }, { status: 'rejected', n: 1 }]);
    const c = app.client();
    assert.equal((await c.login('supervisor', DEMO_PASSWORD)).status, 200, 'the published password works after a rebuild');

    // yesterday's data is stale; tomorrow's boundary has not been reached
    await app.pool.query("UPDATE demo_state SET last_reset_at = now() - interval '1 day'");
    assert.equal(await demo.isStale(app.pool), true);
    assert.equal(await demo.isStale(app.pool, new Date(Date.now() - 2 * 86_400_000)), false);

    app.ctx.maintenance.active = true;
    const paused = await c.get('/api/overview');
    assert.equal(paused.status, 503);
    assert.equal(paused.body.error.code, 'DEMO_REFRESHING');
    assert.equal((await c.get('/api/health')).status, 200, 'health is not gated');
    app.ctx.maintenance.active = false;
    assert.equal(app.ctx.maintenance.active, false);
  } finally {
    await app.close();
  }
});

test('the rebuild refuses to run without demo mode', async () => {
  const app = await startTestApp();
  try {
    await assert.rejects(() => demo.rebuild(app.ctx), /DEMO_MODE is not enabled/);
    assert.ok((await app.pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n > 0, 'nothing was dropped');
  } finally { await app.close(); }
});
