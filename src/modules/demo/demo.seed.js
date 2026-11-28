'use strict';

const fs = require('node:fs');
const path = require('node:path');
const users = require('../users/user.repo');
const { hashPassword } = require('../auth/passwords');
const sources = require('../sources/source.service');
const runs = require('../runs/run.service');
const resolutions = require('../resolutions/resolution.service');
const breakRepo = require('../breaks/break.repo');
const { createWorker } = require('../runs/run.worker');
const { DEMO_PASSWORD, DEMO_USERS } = require('./demo-users');

const DEMO_DATA_DIR = path.join(__dirname, '..', '..', '..', 'demo-data');

/** Creates the five demo accounts (one shared, public password). */
async function seedUsers(ctx) {
  const hash = await hashPassword(DEMO_PASSWORD, ctx.config.scryptLog2N);
  for (const [username, role, displayName] of DEMO_USERS) await users.create(ctx.pool, { username, displayName, role, passwordHash: hash });
  return DEMO_USERS.length;
}

/**
 * Ingests the November sample files through the real services, runs a reconciliation, and leaves a few proposals in
 * different states so the review queue and timelines are not empty. Everything goes through the same code paths
 * (and audit records) as a user would.
 */
async function loadSample(ctx, { log = () => {} } = {}) {
  const actorFor = async (name) => ({ user: await users.findByUsername(ctx.pool, name), ip: null, requestId: 'demo-seed' });
  const analyst = await actorFor('analyst');
  const analyst2 = await actorFor('analyst2');
  const supervisor = await actorFor('supervisor');
  const read = (f) => fs.readFileSync(path.join(DEMO_DATA_DIR, f));
  const l = await sources.ingest(ctx, analyst, { kind: 'ledger', filename: 'ledger-2026-11.csv', buffer: read('ledger-2026-11.csv') });
  const s = await sources.ingest(ctx, analyst, { kind: 'settlement', filename: 'nimbuspay-settlement-2026-11.csv', buffer: read('nimbuspay-settlement-2026-11.csv') });
  const run = await runs.createRun(ctx, analyst, { ledgerFileId: l.file.id, settlementFileId: s.file.id });
  await createWorker(ctx).processNext();
  log(`Loaded sample files and completed run #${run.id}.`);

  const find = async (type, n = 0) => (await breakRepo.list(ctx.pool, { type, status: 'open' }, { limit: 10, offset: 0, sort: 'age:desc' })).rows[n];
  const propose = async (actor, b, code, note) => resolutions.propose(ctx, actor, b.id, { resolutionCode: code, note, breakVersion: b.version });
  const dup = await find('DUPLICATE_SETTLEMENT', 0);
  const p1 = await propose(analyst, dup, 'RECOVER_DUPLICATE', 'Processor settled this reference twice. Requesting a reversal of the second line.');
  const fee = await find('FEE_VARIANCE', 0);
  await propose(analyst2, fee, 'DISPUTE_WITH_PROCESSOR', 'Fee charged is above the contracted 2%. Raising with the processor account manager.');
  const mism = await find('AMOUNT_MISMATCH', 0);
  await propose(analyst, mism, 'CORRECT_LEDGER', 'Processor amount is correct per the customer receipt; ledger entry was keyed wrongly.');
  const mism2 = await find('AMOUNT_MISMATCH', 1);
  const p4 = await propose(analyst2, mism2, 'WRITE_OFF', 'Difference is one paisa from rounding on the processor side.');
  const version = async (id) => (await breakRepo.getBreakRow(ctx.pool, id)).version;
  await resolutions.decide(ctx, supervisor, p1.id, { decision: 'approved', note: 'Reversal requested; confirmed with processor.', breakVersion: await version(dup.id) });
  await resolutions.decide(ctx, supervisor, p4.id, { decision: 'rejected', note: 'Rounding differences are not written off here. Dispute it instead.', breakVersion: await version(mism2.id) });
  log('Created sample proposals: 1 approved, 1 rejected, 2 awaiting review.');
}

module.exports = { seedUsers, loadSample, DEMO_DATA_DIR };
