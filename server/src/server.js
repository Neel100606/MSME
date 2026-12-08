const { createApp } = require('./app');
const env = require('./config/env');
const db = require('./config/db');
const { startScheduler } = require('./jobs/scheduler');

const app = createApp();
startScheduler();
const server = app.listen(env.PORT, () => {
  console.log(`MSME Copilot API listening on port ${env.PORT}`);
});

async function shutdown() {
  server.close();
  await db.destroy();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = { app };
