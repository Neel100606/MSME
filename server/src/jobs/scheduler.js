const { generateAll } = require('../modules/notifications/generator');

/**
 * Runs the alert check on an interval. Off unless ENABLE_JOBS=true, so tests and
 * one-off scripts never start background work.
 */
function startScheduler({ intervalMs = 60 * 60 * 1000 } = {}) {
  if (process.env.ENABLE_JOBS !== 'true') return null;
  const tick = () => generateAll().then((n) => {
    if (n) console.log(`notifications: ${n} new`);
  }).catch((err) => console.error('scheduler tick failed', err));
  const handle = setInterval(tick, intervalMs);
  handle.unref();
  return handle;
}

module.exports = { startScheduler };
