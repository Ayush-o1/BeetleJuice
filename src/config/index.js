'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { z } = require('zod');

// The default is applied to the *input* (before the transform). zod 4's .default() on a transformed schema would
// return the default string unparsed, so an unset flag came back as the truthy string 'false'.
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const flag = (fallback) => z.enum(['true', 'false']).default(fallback).transform((v) => v === 'true');
const int = (min, max) => z.coerce.number().int().min(min).max(max);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: int(1, 65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required').refine((v) => /^postgres(ql)?:\/\//.test(v), {
    message: 'DATABASE_URL must be a postgres:// connection string',
  }),
  // TLS to PostgreSQL. 'verify-full' checks the certificate chain and host name; DATABASE_CA_FILE pins a private CA
  // (managed providers such as Supabase sign with their own root). Do not put sslmode in DATABASE_URL: node-postgres
  // lets the URL override these options.
  DATABASE_SSL: z.enum(['disable', 'verify-full']).default('disable'),
  DATABASE_CA_FILE: z.string().min(1).optional(),
  // Public demo: publishes the demo accounts on the sign-in page and rebuilds the synthetic data set daily.
  DEMO_MODE: flag('false'),
  UPLOAD_DIR: z.string().default('./data/uploads'),
  MAX_UPLOAD_BYTES: int(1024, 100 * 1024 * 1024).default(10 * 1024 * 1024),
  MAX_UPLOAD_ROWS: int(1, 500000).default(50000),
  SESSION_IDLE_MINUTES: int(1, 24 * 60).default(30),
  SESSION_ABSOLUTE_HOURS: int(1, 72).default(8),
  COOKIE_SECURE: bool.optional(),
  TRUST_PROXY: flag('false'),
  // How many reverse proxies sit in front of the app. Render puts two in front of a web service, so 1 would
  // make every visitor look like the same internal address to the per-IP sign-in limit.
  TRUST_PROXY_HOPS: int(1, 5).default(1),
  WORKER_IN_PROCESS: flag('true'),
  WORKER_POLL_MS: int(50, 60000).default(1500),
  RUN_MAX_ATTEMPTS: int(1, 10).default(3),
  RUN_LEASE_SECONDS: int(5, 3600).default(120),
  // scrypt cost. OWASP minimum is N=2^17; lowering is only honoured outside production.
  SCRYPT_LOG2_N: int(10, 20).default(17),
  LOGIN_RATE_MAX: int(1, 100000).default(20),
  LOGIN_RATE_WINDOW_MINUTES: int(1, 1440).default(15),
});

/**
 * Validates the environment once at startup and returns a frozen config object.
 * Throws a single readable error listing every problem rather than failing on the first.
 */
function loadConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  if (e.NODE_ENV === 'production' && e.SCRYPT_LOG2_N < 17) {
    throw new Error('Invalid configuration:\n  - SCRYPT_LOG2_N: must be at least 17 in production');
  }
  const dbName = decodeURIComponent(new URL(e.DATABASE_URL).pathname.slice(1));
  if (e.DEMO_MODE && !/_(demo|test)$/.test(dbName)) {
    throw new Error(`Invalid configuration:\n  - DEMO_MODE: the database name must end in _demo (got "${dbName}"); demo mode publishes credentials and rebuilds the data`);
  }
  if (e.DATABASE_SSL === 'verify-full' && e.DATABASE_CA_FILE && !fs.existsSync(e.DATABASE_CA_FILE)) {
    throw new Error(`Invalid configuration:\n  - DATABASE_CA_FILE: ${e.DATABASE_CA_FILE} does not exist`);
  }
  return Object.freeze({
    env: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL,
    databaseName: dbName,
    databaseSsl: e.DATABASE_SSL,
    databaseCaFile: e.DATABASE_CA_FILE ? path.resolve(e.DATABASE_CA_FILE) : null,
    demoMode: e.DEMO_MODE,
    uploadDir: path.resolve(e.UPLOAD_DIR),
    maxUploadBytes: e.MAX_UPLOAD_BYTES,
    maxUploadRows: e.MAX_UPLOAD_ROWS,
    sessionIdleMinutes: e.SESSION_IDLE_MINUTES,
    sessionAbsoluteHours: e.SESSION_ABSOLUTE_HOURS,
    cookieSecure: e.COOKIE_SECURE ?? e.NODE_ENV === 'production',
    trustProxy: e.TRUST_PROXY,
    trustProxyHops: e.TRUST_PROXY_HOPS,
    workerInProcess: e.WORKER_IN_PROCESS,
    workerPollMs: e.WORKER_POLL_MS,
    runMaxAttempts: e.RUN_MAX_ATTEMPTS,
    runLeaseSeconds: e.RUN_LEASE_SECONDS,
    scryptLog2N: e.SCRYPT_LOG2_N,
    loginRateMax: e.LOGIN_RATE_MAX,
    loginRateWindowMs: e.LOGIN_RATE_WINDOW_MINUTES * 60000,
  });
}

module.exports = { loadConfig };
