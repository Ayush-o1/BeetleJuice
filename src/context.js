'use strict';

const { createPool, sslOptions } = require('./db/pool');
const { createLogger } = require('./lib/logger');
const { createStorage } = require('./modules/sources/storage');

/** Wires config, database pool, logger and file storage into the context every module receives. */
function buildContext(config, { pool, logger } = {}) {
  const log = logger || createLogger(config.logLevel);
  return {
    config,
    logger: log,
    pool: pool || createPool(config.databaseUrl, { ssl: sslOptions(config) }),
    // set while the public demo data set is being rebuilt; the API answers 503 meanwhile
    maintenance: { active: false },
    storage: createStorage(config.uploadDir),
  };
}

module.exports = { buildContext };
