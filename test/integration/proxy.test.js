'use strict';
/** Which address the app treats as the client (sign-in limiter, audit log) for each proxy setting. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('../helpers/app');

async function recordedIp(env, xff) {
  const app = await startTestApp(env);
  try {
    await app.client().request('POST', '/api/auth/login', { body: { username: 'analyst', password: 'wrong-password-1' }, headers: xff ? { 'x-forwarded-for': xff } : {} });
    return (await app.pool.query("SELECT ip FROM audit_events WHERE action = 'auth.login_failed' ORDER BY id DESC LIMIT 1")).rows[0].ip.replace(/^::ffff:/, '');
  } finally { await app.close(); }
}

test('without TRUST_PROXY a forwarded header is ignored (it cannot be used to spoof an address)', async () => {
  assert.equal(await recordedIp({}, '203.0.113.9'), '127.0.0.1');
});

test('TRUST_PROXY_HOPS picks the address the outermost trusted proxy saw, never one the client wrote', async () => {
  // client wrote 192.0.2.66 itself; proxy A saw 203.0.113.9; proxy B (198.51.100.7) connected to us via 127.0.0.1
  const chain = '192.0.2.66, 203.0.113.9, 198.51.100.7';
  assert.equal(await recordedIp({ TRUST_PROXY: 'true' }, chain), '198.51.100.7', 'one hop: the nearest proxy');
  assert.equal(await recordedIp({ TRUST_PROXY: 'true', TRUST_PROXY_HOPS: '2' }, chain), '203.0.113.9', 'two hops: the real client');
});
