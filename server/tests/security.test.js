const jwt = require('jsonwebtoken');
const { app, db, resetDb, registerUser, request } = require('./helpers');
const { createApp } = require('../src/app');
const env = require('../src/config/env');

beforeAll(() => db.migrate.latest());
beforeEach(resetDb);
afterAll(() => db.destroy());

describe('JWT hardening', () => {
  it('rejects a token with the alg:none trick', async () => {
    const u = await registerUser('jwt1');
    const payload = Buffer.from(JSON.stringify({ sub: u.user.id })).toString('base64url');
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${header}.${payload}.`);
    expect(res.status).toBe(401);
  });

  it('rejects a token signed with a different secret', async () => {
    const u = await registerUser('jwt2');
    const forged = jwt.sign({ sub: u.user.id }, 'an_attacker_controlled_secret_value_123', { algorithm: 'HS256' });
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${forged}`)).status).toBe(401);
  });

  it('rejects an expired token', async () => {
    const u = await registerUser('jwt3');
    const expired = jwt.sign({ sub: u.user.id, exp: Math.floor(Date.now() / 1000) - 60 }, env.JWT_SECRET, { algorithm: 'HS256' });
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`)).status).toBe(401);
  });

  it('rejects a tampered payload that claims another user', async () => {
    const victim = await registerUser('jwtVictim');
    const attacker = await registerUser('jwtAttacker');
    const [h, , s] = attacker.token.split('.');
    const body = Buffer.from(JSON.stringify({ sub: victim.user.id, iat: 1 })).toString('base64url');
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${h}.${body}.${s}`);
    expect(res.status).toBe(401);
  });

  it('does not accept a token whose user was deleted', async () => {
    const u = await registerUser('jwtGone');
    await db('users').where({ id: u.user.id }).del();
    const res = await request(app).get('/api/auth/me').set('Authorization', u.auth);
    expect(res.status).toBe(401);
  });
});

describe('rate limiting', () => {
  it('locks out repeated login attempts with a 429', async () => {
    const limited = createApp({ authLimit: 3 });
    for (let i = 0; i < 3; i++) {
      await request(limited).post('/api/auth/login').send({ email: 'x@example.com', password: 'wrong-password' });
    }
    const res = await request(limited).post('/api/auth/login').send({ email: 'x@example.com', password: 'wrong-password' });
    expect(res.status).toBe(429);
    expect(res.body.error).toMatch(/Too many attempts/);
  });
});

describe('tenant isolation sweep', () => {
  // Every business-scoped route, for both read and write. Another user must get 404 for each.
  const ROUTES = [
    ['get', '/customers'], ['get', '/customers/1'],
    ['get', '/suppliers'], ['get', '/suppliers/1/materials'], ['get', '/suppliers/by-material/1'],
    ['get', '/materials'], ['get', '/expense-categories'],
    ['get', '/invoices'], ['get', '/invoices/1'], ['post', '/invoices/1/void'],
    ['get', '/bills'], ['get', '/bills/1'],
    ['get', '/receipts'], ['get', '/receipts/1'], ['post', '/receipts/1/allocations'],
    ['get', '/supplier-payments'], ['get', '/supplier-payments/1'],
    ['get', '/expenses'], ['patch', '/expenses/1'], ['delete', '/expenses/1'],
    ['get', '/summary'], ['get', '/aging'], ['get', '/documents'], ['get', '/documents/1/content'],
    ['get', '/dashboard/monthly'], ['get', '/dashboard/overdue'],
    ['get', '/reports'], ['get', '/reports/income-expense?format=csv'],
    ['get', '/ml/status'], ['get', '/ml/cash-forecast'], ['get', '/ml/customer-risk'], ['get', '/ml/expense-anomalies'],
    ['post', '/copilot/ask'],
    ['get', '/notifications'], ['post', '/notifications/refresh'], ['post', '/notifications/1/read'],
  ];

  it('blocks every business-scoped route for a user who does not own the business', async () => {
    const owner = await registerUser('sweepOwner');
    const intruder = await registerUser('sweepIntruder');
    const biz = (await request(app).post('/api/businesses').set('Authorization', owner.auth).send({ name: 'Private Co' })).body.business;
    const failures = [];
    for (const [method, path] of ROUTES) {
      const url = `/api/businesses/${biz.id}${path}`;
      const req = request(app)[method](url).set('Authorization', intruder.auth);
      const res = method === 'post' && path.includes('/copilot') ? await req.send({ question: 'owes me' })
        : method === 'post' || method === 'patch' ? await req.send({}) : await req;
      // Must be the access check's own answer, not a 404 for a missing record.
      if (res.status !== 404 || res.body?.error !== 'Business not found') {
        failures.push(`${method.toUpperCase()} ${path} -> ${res.status} ${res.body?.error || ''}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('blocks every business-scoped route without a login', async () => {
    const owner = await registerUser('sweepOwner2');
    const biz = (await request(app).post('/api/businesses').set('Authorization', owner.auth).send({ name: 'Anon Co' })).body.business;
    const failures = [];
    for (const [method, path] of ROUTES) {
      const res = await request(app)[method](`/api/businesses/${biz.id}${path}`);
      if (res.status !== 401) failures.push(`${method.toUpperCase()} ${path} -> ${res.status}`);
    }
    expect(failures).toEqual([]);
  });
});
