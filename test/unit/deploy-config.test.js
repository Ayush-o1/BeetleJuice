'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../../src/config');
const { sslOptions } = require('../../src/db/pool');
const { resetBoundary, nextReset, publicInfo, assertDemoDatabase } = require('../../src/modules/demo/demo.service');

const base = { DATABASE_URL: 'postgres://localhost:5432/beetlejuice_dev' };

test('boolean settings are real booleans, including their defaults (regression: unset TRUST_PROXY meant "trust")', () => {
  const c = loadConfig(base);
  assert.equal(c.trustProxy, false);
  assert.equal(c.workerInProcess, true);
  assert.equal(c.demoMode, false);
  assert.equal(loadConfig({ ...base, TRUST_PROXY: 'true' }).trustProxy, true);
  assert.equal(loadConfig({ ...base, WORKER_IN_PROCESS: 'false' }).workerInProcess, false);
  assert.throws(() => loadConfig({ ...base, TRUST_PROXY: 'yes' }), /TRUST_PROXY/);
  assert.equal(loadConfig(base).trustProxyHops, 1);
  assert.equal(loadConfig({ ...base, TRUST_PROXY_HOPS: '2' }).trustProxyHops, 2);
  assert.throws(() => loadConfig({ ...base, TRUST_PROXY_HOPS: '0' }), /TRUST_PROXY_HOPS/);
});

test('database TLS is off by default and verify-full pins the given CA', () => {
  assert.equal(sslOptions(loadConfig(base)), undefined);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bj-ca-'));
  const ca = path.join(dir, 'root.crt');
  fs.writeFileSync(ca, '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n');
  const ssl = sslOptions(loadConfig({ ...base, DATABASE_SSL: 'verify-full', DATABASE_CA_FILE: ca }));
  assert.equal(ssl.rejectUnauthorized, true, 'certificate verification is never switched off');
  assert.match(ssl.ca, /BEGIN CERTIFICATE/);
  assert.deepEqual(sslOptions(loadConfig({ ...base, DATABASE_SSL: 'verify-full' })), { rejectUnauthorized: true });
  assert.throws(() => loadConfig({ ...base, DATABASE_SSL: 'verify-full', DATABASE_CA_FILE: path.join(dir, 'missing.crt') }), /DATABASE_CA_FILE/);
  assert.throws(() => loadConfig({ ...base, DATABASE_SSL: 'require' }), /DATABASE_SSL/, 'no unverified TLS mode exists');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('demo mode refuses any database whose name does not end in _demo (or _test)', () => {
  assert.throws(() => loadConfig({ ...base, DEMO_MODE: 'true' }), /DEMO_MODE/);
  assert.throws(() => loadConfig({ DATABASE_URL: 'postgres://h/postgres', DEMO_MODE: 'true' }), /DEMO_MODE/);
  assert.equal(loadConfig({ DATABASE_URL: 'postgres://h/beetlejuice_demo', DEMO_MODE: 'true' }).demoMode, true);
  assert.equal(loadConfig(base).demoMode, false, 'off unless asked for');
  assert.throws(() => assertDemoDatabase(loadConfig({ DATABASE_URL: 'postgres://h/beetlejuice_demo' })), /DEMO_MODE is not enabled/);
});

test('the demo is rebuilt at 00:00 UTC; the public info names three roles and no internal detail', () => {
  const now = new Date('2026-11-28T23:59:59Z');
  assert.equal(resetBoundary(now).toISOString(), '2026-11-28T00:00:00.000Z');
  assert.equal(nextReset(now).toISOString(), '2026-11-29T00:00:00.000Z');
  assert.equal(resetBoundary(new Date('2026-11-29T00:00:00Z')).toISOString(), '2026-11-29T00:00:00.000Z');
  const info = publicInfo(now);
  assert.deepEqual(info.accounts.map((a) => a.role), ['analyst', 'supervisor', 'auditor']);
  assert.deepEqual(Object.keys(info).sort(), ['accounts', 'nextResetAt', 'password', 'resetsDailyAt']);
  assert.equal(info.nextResetAt, '2026-11-29T00:00:00.000Z');
});
