'use strict';
/** Public demo sign-in (DEMO_MODE=true) in Chrome: the role buttons, accessibility in both themes, and no console errors. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('../helpers/app');
const { launch, axeViolations } = require('../helpers/browser');
const { DEMO_PASSWORD } = require('../../src/modules/demo/demo-users');
const { hashPassword } = require('../../src/modules/auth/passwords');

let browser; let skipReason; let app;
test.before(async () => {
  ({ browser, skipReason } = await launch());
  if (skipReason) return;
  app = await startTestApp({ DEMO_MODE: 'true' });
  // the published password, as on the real demo
  const hash = await hashPassword(DEMO_PASSWORD, app.config.scryptLog2N);
  for (const u of ['analyst', 'supervisor', 'auditor']) await app.pool.query('UPDATE users SET password_hash = $1 WHERE username = $2', [hash, u]);
});
test.after(async () => { await browser?.close(); await app?.close(); });

const settle = (page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

test('demo sign-in: each role button signs in as that role; the shell says it is a public demo', async (t) => {
  if (skipReason) return t.skip(skipReason);
  const issues = [];
  for (const [label, role] of [['Analyst', 'Reconciliation Analyst'], ['Supervisor', 'Reconciliation Supervisor'], ['Auditor', 'Auditor']]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') issues.push(`${label}: ${m.text()}`); });
    await page.goto(app.base);
    await page.getByRole('button', { name: new RegExp(`^Sign in as ${label}`) }).click();
    await page.waitForSelector('.shell');
    assert.match(await page.locator('.user-chip').innerText(), new RegExp(role));
    assert.equal(await page.locator('.topbar .badge').first().innerText(), 'Public demo · synthetic data');
    await ctx.close();
  }
  assert.deepEqual(issues, []);
});

test('demo sign-in page: axe-clean in light and dark, on desktop and phone, with the shared password shown', async (t) => {
  if (skipReason) return t.skip(skipReason);
  const found = [];
  for (const colorScheme of ['light', 'dark']) {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const ctx = await browser.newContext({ viewport, colorScheme });
      const page = await ctx.newPage();
      await page.goto(app.base); await page.waitForSelector('.demo-accounts'); await settle(page);
      assert.match(await page.locator('.demo-accounts').innerText(), new RegExp(DEMO_PASSWORD));
      for (const v of await axeViolations(page)) found.push(`${colorScheme} ${viewport.width}: ${v}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `no horizontal scroll at ${viewport.width}px (${overflow}px)`);
      await ctx.close();
    }
  }
  assert.deepEqual(found, []);
});

test('outside demo mode the sign-in page offers no accounts', async (t) => {
  if (skipReason) return t.skip(skipReason);
  const plain = await startTestApp();
  try {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(plain.base); await page.waitForSelector('input[name=password]');
    assert.equal(await page.locator('.demo-accounts').count(), 0);
    assert.doesNotMatch(await page.locator('body').innerText(), new RegExp(DEMO_PASSWORD));
    await ctx.close();
  } finally { await plain.close(); }
});
