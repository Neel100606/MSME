const fs = require('fs/promises');
const path = require('path');
const env = require('../config/env');

const root = path.resolve(__dirname, '../..', env.LOCAL_STORAGE_DIR);

/** Resolves a storage key to a path that must stay inside the storage root. */
function resolveSafe(key) {
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error('Invalid storage key');
  return full;
}

async function put(key, buffer) {
  const full = resolveSafe(key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, buffer, { flag: 'wx' });
}

async function get(key) {
  return fs.readFile(resolveSafe(key));
}

async function remove(key) {
  await fs.rm(resolveSafe(key), { force: true });
}

module.exports = { put, get, remove, root };
