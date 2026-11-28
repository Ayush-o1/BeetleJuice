'use strict';

/**
 * End-to-end smoke test against a DEPLOYED public demo, through the public HTTPS API only:
 *
 *   node scripts/smoke-demo.js https://beetlejuice-demo.onrender.com
 *
 * It writes (an upload pair, a run, a note, a proposal and a decision), so it refuses to run unless the target says it
 * is a public demo (GET /api/demo). Everything it creates disappears at the next daily rebuild. Exit code 0 = all passed.
 */

const fs = require('node:fs');
const path = require('node:path');

const base = (process.argv[2] || '').replace(/\/$/, '');
if (!/^https?:\/\//.test(base)) { console.error('usage: node scripts/smoke-demo.js <base-url>'); process.exit(2); }

class Client {
  constructor() { this.cookie = null; this.csrf = null; }
  async req(method, url, { body, raw, headers = {} } = {}) {
    const h = { accept: 'application/json', ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (this.csrf && method !== 'GET' && !('x-csrf-token' in h)) h['x-csrf-token'] = this.csrf;
    let payload = raw;
    if (body !== undefined) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + url, { method, headers: h, body: payload, redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); if (kv.startsWith('bj_session=')) this.cookie = kv.endsWith('=') ? null : kv; }
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    return { status: res.status, body: json, headers: res.headers };
  }
  get(u) { return this.req('GET', u); }
  post(u, body) { return this.req('POST', u, { body }); }
}

const results = [];
async function check(name, fn) {
  try { const note = await fn(); results.push({ name, ok: true, note }); console.log(`  ✔ ${name}${note ? ` (${note})` : ''}`); } catch (e) { results.push({ name, ok: false, note: e.message }); console.log(`  ✖ ${name}: ${e.message}`); }
}
function expect(cond, msg) { if (!cond) throw new Error(msg); }

(async () => {
  console.log(`Smoke test: ${base}`);
  const anon = new Client();
  const demo = await anon.get('/api/demo');
  if (demo.status !== 200 || !demo.body?.data?.password) { console.error('Refusing: the target is not a public demo (GET /api/demo returned no demo accounts).'); process.exit(2); }
  const PASSWORD = demo.body.data.password;
  const login = async (u) => { const c = new Client(); const r = await c.post('/api/auth/login', { username: u, password: PASSWORD }); expect(r.status === 200, `login ${u}: ${r.status}`); c.csrf = r.body.data.csrfToken; return { c, r }; };

  await check('health endpoint answers ok and reaches the database', async () => {
    const r = await anon.get('/api/health'); expect(r.status === 200 && r.body.status === 'ok', `${r.status} ${JSON.stringify(r.body)}`);
  });
  await check('security headers on the application', async () => {
    const res = await fetch(`${base}/`);
    const csp = res.headers.get('content-security-policy') || '';
    expect(/script-src 'self'/.test(csp) && !/unsafe-inline/.test(csp.split('script-src')[1] || ''), `CSP: ${csp}`);
    expect(base.startsWith('http://') || /max-age=\d+/.test(res.headers.get('strict-transport-security') || ''), 'HSTS missing');
    expect(res.headers.get('x-content-type-options') === 'nosniff', 'nosniff missing');
    return 'CSP, HSTS, nosniff';
  });
  await check('protected endpoints refuse anonymous callers', async () => {
    for (const u of ['/api/breaks', '/api/audit', '/api/overview', '/api/settings', '/api/runs']) { const r = await anon.get(u); expect(r.status === 401, `${u} -> ${r.status}`); }
  });
  await check('wrong password is refused with a generic message', async () => {
    const r = await new Client().post('/api/auth/login', { username: 'analyst', password: 'not-the-password-1' });
    expect(r.status === 401 && /Invalid username or password/.test(r.body.error.message), `${r.status}`);
  });

  const { c: analyst, r: alogin } = await login('analyst');
  await check('session cookie is HttpOnly, Secure and SameSite', async () => {
    const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'auditor', password: PASSWORD }) });
    const c = (res.headers.getSetCookie?.() ?? []).find((x) => x.startsWith('bj_session=')) || '';
    expect(/HttpOnly/i.test(c) && /SameSite=(Strict|Lax)/i.test(c) && (base.startsWith('http://') || /Secure/i.test(c)), c.replace(/=[^;]+/, '=<token>'));
    return 'HttpOnly; Secure; SameSite';
  });
  await check('writes without the CSRF token are refused', async () => {
    const r = await analyst.req('POST', '/api/runs', { body: {}, headers: { 'x-csrf-token': 'wrong' } }); expect(r.status === 403, `${r.status}`);
  });
  await check('sample data set is present (overview)', async () => {
    const r = await analyst.get('/api/overview'); expect(r.status === 200, `${r.status}`);
    return `analyst signed in as ${alogin.body.data.user.displayName}`;
  });

  // Reconciliation with a fresh synthetic scenario whose outcome was constructed when it was generated. Identical files
  // are refused as duplicates (409), so take the first committed scenario not yet uploaded since the last rebuild.
  const scenariosDir = path.join(__dirname, '..', 'demo-data', 'scenarios');
  const stamp = Date.now().toString(36);
  let runId; let expected; let scenario;
  await check('upload a ledger and a settlement file; both validate', async () => {
    const up = (dir, kind, file) => analyst.req('POST', `/api/sources/${kind}`, { raw: fs.readFileSync(path.join(dir, file)), headers: { 'content-type': 'text/csv', 'x-filename': encodeURIComponent(`smoke-${stamp}-${file}`) } });
    for (const name of fs.readdirSync(scenariosDir).filter((n) => fs.existsSync(path.join(scenariosDir, n, 'expected.json'))).sort()) {
      const dir = path.join(scenariosDir, name);
      if (!JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8')).transactions.breaks) continue; // needs a break to resolve
      const l = await up(dir, 'ledger', 'ledger.csv');
      if (l.status === 409) continue;
      const s = await up(dir, 'settlement', 'settlement.csv');
      if (s.status === 409) continue;
      expect(l.status === 201 && s.status === 201, `${name}: uploads ${l.status}/${s.status}: ${JSON.stringify(l.body?.error || s.body?.error)}`);
      expected = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8')); scenario = name;
      expect(l.body.data.file.acceptedRows === expected.ledgerRows.accepted, `${name}: ledger accepted ${l.body.data.file.acceptedRows}`);
      expect(s.body.data.file.acceptedRows === expected.settlementRows.accepted, `${name}: settlement accepted ${s.body.data.file.acceptedRows}`);
      const run = await analyst.post('/api/runs', { ledgerFileId: l.body.data.file.id, settlementFileId: s.body.data.file.id, asOfDate: expected.asOfDate });
      expect(run.status === 202, `run ${run.status}`); runId = run.body.data.id;
      return `scenario "${name}", run #${runId} queued`;
    }
    throw new Error('every committed scenario was already uploaded since the last daily rebuild');
  });
  await check('the worker completes the run with the expected outcome', async () => {
    expect(runId, 'no run');
    let d;
    for (let i = 0; i < 60; i++) { d = (await analyst.get(`/api/runs/${runId}`)).body.data; if (['completed', 'failed'].includes(d.status)) break; await new Promise((r) => setTimeout(r, 1000)); }
    expect(d.status === 'completed', `run status ${d.status}`);
    const sum = d.summary;
    expect(sum.matched === expected.transactions.matched && sum.pending === expected.transactions.pending, `matched ${sum.matched}/${expected.transactions.matched}, pending ${sum.pending}`);
    for (const [t, n] of Object.entries(expected.breaksByType)) expect((sum.breaksByType[t] || 0) === n, `${t}: ${sum.breaksByType[t] || 0} vs ${n}`);
    expect(sum.totalBreaks === expected.totalBreaks, `breaks ${sum.totalBreaks} vs ${expected.totalBreaks}`);
    return `${scenario}: ${sum.matched} matched, ${sum.pending} pending, ${sum.totalBreaks} breaks, exactly as constructed`;
  });

  // Maker-checker on one of the new breaks.
  let breakId; let proposalId;
  await check('analyst notes and proposes; analyst cannot decide', async () => {
    const list = (await analyst.get(`/api/breaks?runId=${runId}&status=open&pageSize=10`)).body.data;
    expect(list.length, `scenario ${scenario} produced no open break`); breakId = list[0].id;
    let b = (await analyst.get(`/api/breaks/${breakId}`)).body.data;
    expect((await analyst.post(`/api/breaks/${breakId}/notes`, { body: `Smoke test ${stamp}: confirmed with the processor portal.` })).status === 201, 'note');
    b = (await analyst.get(`/api/breaks/${breakId}`)).body.data;
    const p = await analyst.post(`/api/breaks/${breakId}/proposals`, { resolutionCode: 'DISPUTE_WITH_PROCESSOR', note: `Smoke test ${stamp}: raise with processor.`, breakVersion: b.version });
    expect(p.status === 201, `propose ${p.status} ${JSON.stringify(p.body?.error)}`); proposalId = p.body.data.id;
    const self = await analyst.post(`/api/proposals/${proposalId}/decision`, { decision: 'approved', breakVersion: b.version + 1 });
    expect(self.status === 403, `analyst decision -> ${self.status}`);
    return `break ${breakId}, proposal ${proposalId}`;
  });
  const { c: auditor } = await login('auditor');
  await check('auditor is read-only (cannot note, propose, decide, upload or change settings)', async () => {
    const tries = [
      await auditor.post(`/api/breaks/${breakId}/notes`, { body: 'not allowed here' }),
      await auditor.post(`/api/proposals/${proposalId}/decision`, { decision: 'approved', breakVersion: 1 }),
      await auditor.req('PUT', '/api/settings', { body: {} }),
      await auditor.req('POST', '/api/sources/ledger', { raw: 'x', headers: { 'content-type': 'text/csv', 'x-filename': 'x.csv' } }),
    ];
    expect(tries.every((r) => r.status === 403), tries.map((r) => r.status).join(','));
  });
  const { c: supervisor } = await login('supervisor');
  await check('supervisor approves; the break is resolved', async () => {
    const b = (await supervisor.get(`/api/breaks/${breakId}`)).body.data;
    const r = await supervisor.post(`/api/proposals/${proposalId}/decision`, { decision: 'approved', note: 'Smoke test approval.', breakVersion: b.version });
    expect(r.status === 200, `decide ${r.status} ${JSON.stringify(r.body?.error)}`);
    const after = (await supervisor.get(`/api/breaks/${breakId}`)).body.data; expect(after.status === 'resolved', `status ${after.status}`);
  });
  await check('a decided proposal cannot be decided again', async () => {
    const r = await supervisor.post(`/api/proposals/${proposalId}/decision`, { decision: 'rejected', note: 'second decision', breakVersion: 99 });
    expect(r.status >= 400 && r.status < 500, `${r.status}`); return `${r.status}`;
  });
  await check('the audit log recorded the whole sequence', async () => {
    const r = await auditor.get(`/api/audit?pageSize=100&hide=auth`); expect(r.status === 200, `${r.status}`);
    const mine = r.body.data.filter((e) => e.entityId === String(breakId) || e.entityId === String(proposalId) || e.relatedBreakId === breakId || e.relatedRunId === runId || e.entityId === String(runId));
    const actions = new Set(mine.map((e) => e.action));
    for (const a of ['run.created', 'break.note_added', 'proposal.created', 'proposal.approved']) expect([...actions].some((x) => x === a || x.startsWith(a.split('.')[0])), `missing ${a} in ${[...actions].join(',')}`);
    return [...actions].sort().join(', ');
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (process.env.SMOKE_JSON) fs.writeFileSync(process.env.SMOKE_JSON, JSON.stringify({ base, at: new Date().toISOString(), runId, breakId, proposalId, results }, null, 2));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
