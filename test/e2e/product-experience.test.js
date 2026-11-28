'use strict';
/**
 * v1.3.0 screens in Chrome: the reconciliation position (run detail and overview), the two-person control on the
 * break page for each role and state, the review queue's waiting time, and the audit log's day grouping and status
 * changes. Figures shown must equal what the API returns; axe must stay clean in both themes and on a phone.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, PASSWORD } = require('../helpers/app');
const { launch, openAs, loadScenario, axeViolations } = require('../helpers/browser');

let browser; let skipReason; let app; let worker; let runId; let breakId;
const issues = [];
const settle = (page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
const fmtInt = (n) => new Intl.NumberFormat('en-IN').format(n);

test.before(async () => {
  ({ browser, skipReason } = await launch());
  if (skipReason) return;
  app = await startTestApp({ WORKER_POLL_MS: '100' });
  worker = app.worker(); worker.start();
  const analyst = await app.as('analyst');
  ({ runId } = await loadScenario(analyst, 'break-storm', 'normal'));
  const open = (await analyst.get(`/api/breaks?runId=${runId}&status=open&pageSize=5`)).body.data;
  breakId = open[0].id;
});
test.after(async () => { await worker?.stop(); await browser?.close(); await app?.close(); });

test('run detail and overview show the reconciliation position with the API figures', async (t) => {
  if (skipReason) return t.skip(skipReason);
  const api = await app.as('auditor');
  const run = (await api.get(`/api/runs/${runId}`)).body.data;
  const v = run.valueByOutcome;
  const { ctx, page } = await openAs(browser, app, 'auditor', { password: PASSWORD, issues });
  await page.goto(`${app.base}/#/runs/${runId}`); await page.waitForSelector('.position'); await settle(page);
  const text = await page.locator('.position').innerText();
  const pct = `${(Math.floor((v.matched.count / run.summary.inputs.ledgerEntries) * 1000) / 10).toFixed(1)}%`;
  assert.match(text, new RegExp(pct.replace('.', '\\.')), 'match rate');
  for (const n of [v.matched.count, v.pending.count, v.breaks.count, v.declaredBatches.count]) assert.match(text, new RegExp(`\\b${fmtInt(n)}\\b`));
  assert.match(text, /not added/, 'the panel says the amounts are not a total');
  assert.equal(await page.locator('.position table caption').count(), 2, 'both tables are captioned');

  await page.goto(`${app.base}/#/`); await page.waitForSelector('.position.compact');
  assert.match(await page.locator('.position.compact').innerText(), new RegExp(pct.replace('.', '\\.')));
  await ctx.close();
});

test('two-person control: each role sees who acts next and what they may do; the server still decides', async (t) => {
  if (skipReason) return t.skip(skipReason);
  // analyst, open break: step 1 is current
  const a = await openAs(browser, app, 'analyst', { password: PASSWORD, issues });
  await a.page.goto(`${app.base}/#/breaks/${breakId}`); await a.page.waitForSelector('.ctl');
  assert.match(await a.page.locator('.ctl-step.is-current').innerText(), /Analyst proposes/);
  assert.match(await a.page.locator('.ctl-you').innerText(), /You can propose/);
  await a.page.selectOption('select[required]', 'DISPUTE_WITH_PROCESSOR');
  await a.page.fill('textarea[required]', 'Processor charged a different amount; raising it with them.');
  await a.page.click('button:has-text("Submit for review")'); await a.page.click('dialog button[type=submit]');
  await a.page.waitForSelector('.ctl-step.is-current:has-text("Another person decides")');
  assert.match(await a.page.locator('.ctl-step.is-done').innerText(), /Priya Nair proposed “Dispute with processor”/);
  assert.match(await a.page.locator('.ctl-you').innerText(), /You cannot decide/);
  assert.equal(await a.page.getByRole('button', { name: 'Approve', exact: true }).count(), 0);
  await a.ctx.close();

  // supervisor: may decide, and the panel names the maker it must differ from
  const s = await openAs(browser, app, 'supervisor', { password: PASSWORD, issues });
  await s.page.goto(`${app.base}/#/breaks/${breakId}`); await s.page.waitForSelector('.ctl');
  assert.match(await s.page.locator('.ctl-step.is-current').innerText(), /other than Priya Nair/);
  assert.match(await s.page.locator('.ctl-you').innerText(), /You can approve or reject/);
  for (const v of await axeViolations(s.page)) issues.push(`axe break page: ${v}`);
  await s.page.getByRole('button', { name: 'Approve', exact: true }).click(); await s.page.click('dialog button[type=submit]');
  await s.page.waitForSelector('.ctl-step.is-done:has-text("Meera Iyer approved")');
  assert.match(await s.page.locator('.ctl-you').innerText(), /resolved and can no longer change/);
  await s.ctx.close();
});

test('review queue shows how long each proposal has waited', async (t) => {
  if (skipReason) return t.skip(skipReason);
  const analyst = await app.as('analyst');
  const b = (await analyst.get(`/api/breaks?runId=${runId}&status=open&pageSize=5`)).body.data[0];
  await analyst.post(`/api/breaks/${b.id}/proposals`, { resolutionCode: 'NO_ACTION', note: 'Timing only; it settles tomorrow.', breakVersion: b.version });
  const { ctx, page } = await openAs(browser, app, 'supervisor', { password: PASSWORD, issues });
  await page.goto(`${app.base}/#/review`); await page.waitForSelector('table.data-table tbody tr');
  const headers = await page.locator('table.data-table thead th').allInnerTexts();
  assert.ok(headers.some((x) => /waiting/i.test(x)), `columns: ${headers.join(', ')}`);
  assert.match(await page.locator('table.data-table tbody tr').first().innerText(), /\b\d+ (min|h|d)\b/);
  await ctx.close();
});

test('audit log groups by day and states each status change the state machine allows', async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { ctx, page } = await openAs(browser, app, 'auditor', { password: PASSWORD, issues });
  await page.goto(`${app.base}/#/audit`); await page.waitForSelector('table.data-table tbody tr');
  assert.equal(await page.locator('.when-day').count() >= 1, true, 'the first row of a day shows the date');
  assert.ok(await page.locator('.when-time').count() > await page.locator('.when-day').count(), 'later rows show only the time');
  // the arrow is aria-hidden and followed by a visually hidden "to" for screen readers
  const transitions = (await page.locator('.transition').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').replace(/→ to /g, '→ '));
  assert.ok(transitions.some((x) => /Break status: open → awaiting review/.test(x)), transitions.join(' | '));
  assert.ok(transitions.some((x) => /Break status: awaiting review → resolved/.test(x)));
  assert.ok(transitions.some((x) => /Proposal status: pending → approved/.test(x)));
  assert.equal(await page.locator('td .transition:has-text("new")').count(), 0, 'creations are not shown as changes');
  await ctx.close();
});

test('the new screens are axe-clean in light and dark, on desktop and phone', async (t) => {
  if (skipReason) return t.skip(skipReason);
  const found = [];
  for (const colorScheme of ['light', 'dark']) {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const { ctx, page } = await openAs(browser, app, 'supervisor', { password: PASSWORD, issues, viewport, colorScheme });
      for (const route of ['/', `/runs/${runId}`, `/breaks/${breakId}`, '/review', '/audit']) {
        await page.goto(`${app.base}/#${route}`); await page.waitForLoadState('networkidle'); await settle(page);
        for (const v of await axeViolations(page)) found.push(`${colorScheme} ${viewport.width} ${route}: ${v}`);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (overflow > 1) found.push(`${colorScheme} ${viewport.width} ${route}: horizontal overflow ${overflow}px`);
      }
      await ctx.close();
    }
  }
  assert.deepEqual(found, []);
});

test('no console errors on the new screens', () => {
  if (skipReason) return;
  assert.deepEqual(issues.filter((i) => !/status of (403|409)/.test(i)), []);
});

test('loading placeholders are valid status regions (axe runs while data is still loading)', async (t) => {
  if (skipReason) return t.skip(skipReason);
  const { ctx, page } = await openAs(browser, app, 'supervisor', { password: PASSWORD, issues });
  // hold the results request so the skeleton stays on screen while axe runs
  let release; const held = new Promise((r) => { release = r; });
  await page.route('**/api/runs/*/results*', async (route) => { await held; await route.continue(); });
  await page.goto(`${app.base}/#/runs/${runId}`); await page.waitForSelector('[role=status][aria-busy=true]');
  const found = await axeViolations(page);
  assert.equal(await page.locator('[role=status][aria-busy=true]').first().innerText(), 'Loading…');
  release(); await page.waitForSelector('table.data-table tbody tr');   // let the held request finish before closing
  await ctx.close();
  assert.deepEqual(found, []);
});
