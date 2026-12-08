const { app, db, resetDb, registerUser, request } = require('./helpers');

beforeAll(() => db.migrate.latest());
beforeEach(resetDb);
afterAll(() => db.destroy());

const createBiz = (u, name) => request(app)
  .post('/api/businesses').set('Authorization', u.auth)
  .send({ name, gstin: null, opening_cash_balance: 1000 });

describe('business workspaces and tenant isolation', () => {
  it('one user can own several businesses and list them all', async () => {
    const owner = await registerUser('multi');
    const a = await createBiz(owner, 'ABC Manufacturing');
    const b = await createBiz(owner, 'ABC Trading');
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);

    const list = await request(app).get('/api/businesses').set('Authorization', owner.auth);
    expect(list.body.businesses.map((x) => x.name)).toEqual(['ABC Manufacturing', 'ABC Trading']);
    expect(typeof list.body.businesses[0].opening_cash_balance).toBe('number');
  });

  it('another user cannot read, update, or see a business they do not own (404, no existence leak)', async () => {
    const alice = await registerUser('alice');
    const bob = await registerUser('bob');
    const biz = (await createBiz(alice, 'Alice Co')).body.business;

    const read = await request(app).get(`/api/businesses/${biz.id}`).set('Authorization', bob.auth);
    const patch = await request(app).patch(`/api/businesses/${biz.id}`)
      .set('Authorization', bob.auth).send({ name: 'Hacked' });
    const missing = await request(app).get('/api/businesses/999999').set('Authorization', bob.auth);

    expect(read.status).toBe(404);
    expect(patch.status).toBe(404);
    expect(missing.body).toEqual(read.body);

    const row = await db('businesses').where({ id: biz.id }).first();
    expect(row.name).toBe('Alice Co');
  });

  it('owner can read and update their own business', async () => {
    const owner = await registerUser('own');
    const biz = (await createBiz(owner, 'Old Name')).body.business;
    const res = await request(app).patch(`/api/businesses/${biz.id}`)
      .set('Authorization', owner.auth).send({ name: 'New Name', address: 'Pune' });
    expect(res.status).toBe(200);
    expect(res.body.business.name).toBe('New Name');
  });

  it('rejects an invalid GSTIN and rejects a non-numeric business id', async () => {
    const owner = await registerUser('gst');
    const bad = await request(app).post('/api/businesses').set('Authorization', owner.auth)
      .send({ name: 'X', gstin: 'NOT-A-GSTIN' });
    expect(bad.status).toBe(400);
    const junk = await request(app).get('/api/businesses/abc').set('Authorization', owner.auth);
    expect(junk.status).toBe(400);
  });

  it('database rejects a malformed GSTIN even if the API check were bypassed', async () => {
    const owner = await registerUser('dbcheck');
    await expect(db('businesses').insert({
      owner_user_id: owner.user.id, name: 'Raw', gstin: 'BADVALUE',
    })).rejects.toThrow();
  });
});
