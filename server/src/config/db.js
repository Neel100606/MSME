const knex = require('knex');
const pg = require('pg');
const env = require('./env');

// DATE columns come back as plain 'YYYY-MM-DD' strings instead of JS Dates (avoids timezone shifts).
pg.types.setTypeParser(1082, (v) => v);

const db = knex({
  client: 'pg',
  connection: env.DATABASE_URL,
  pool: { min: 0, max: 10 },
});

module.exports = db;
