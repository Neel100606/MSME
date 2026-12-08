const env = require('../config/env');
const local = require('./localAdapter');
const s3 = require('./s3Adapter');

/** Picks the storage backend from STORAGE_DRIVER. Both expose put/get/remove. */
const adapter = env.STORAGE_DRIVER === 's3' ? s3 : local;

module.exports = adapter;
