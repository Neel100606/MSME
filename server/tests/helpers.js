const request = require('supertest');
const db = require('../src/config/db');
const { createApp } = require('../src/app');

const app = createApp();

async function resetDb() {
  await db.raw('TRUNCATE businesses, users RESTART IDENTITY CASCADE');
}

async function registerUser(label) {
  const res = await request(app).post('/api/auth/register').send({
    email: `${label}@example.com`,
    password: 'password123',
    full_name: `User ${label}`,
  });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.token, user: res.body.user, auth: `Bearer ${res.body.token}` };
}

module.exports = { app, db, resetDb, registerUser, request };
