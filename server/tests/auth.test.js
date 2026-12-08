const { app, db, resetDb, request } = require('./helpers');

beforeAll(() => db.migrate.latest());
beforeEach(resetDb);
afterAll(() => db.destroy());

describe('auth', () => {
  it('registers, logs in, and returns the current user', async () => {
    const reg = await request(app).post('/api/auth/register')
      .send({ email: 'Owner@Example.com', password: 'password123', full_name: 'Owner' });
    expect(reg.status).toBe(201);
    expect(reg.body.user.email).toBe('owner@example.com');
    expect(reg.body.user.password_hash).toBeUndefined();

    const login = await request(app).post('/api/auth/login')
      .send({ email: 'owner@example.com', password: 'password123' });
    expect(login.status).toBe(200);

    const me = await request(app).get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(me.body.user.full_name).toBe('Owner');
  });

  it('rejects duplicate email and wrong password with the same generic message for unknown users', async () => {
    await request(app).post('/api/auth/register')
      .send({ email: 'a@example.com', password: 'password123', full_name: 'A' });
    const dup = await request(app).post('/api/auth/register')
      .send({ email: 'a@example.com', password: 'password123', full_name: 'A' });
    expect(dup.status).toBe(409);

    const wrong = await request(app).post('/api/auth/login')
      .send({ email: 'a@example.com', password: 'nope-nope' });
    const unknown = await request(app).post('/api/auth/login')
      .send({ email: 'ghost@example.com', password: 'nope-nope' });
    expect(wrong.status).toBe(401);
    expect(unknown.body.error).toBe(wrong.body.error);
  });

  it('blocks protected routes without a valid token', async () => {
    expect((await request(app).get('/api/businesses')).status).toBe(401);
    expect((await request(app).get('/api/businesses').set('Authorization', 'Bearer junk')).status).toBe(401);
  });
});
