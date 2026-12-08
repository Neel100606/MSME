const { app, db, resetDb, registerUser, request } = require('./helpers');
const { startMock } = require('./mlMock');

let mock;
beforeAll(async () => { await db.migrate.latest(); mock = await startMock(); });
beforeEach(async () => { await resetDb(); mock.state.calls = []; mock.state.lastAnswerRequest = null; mock.state.failNext = false; });
afterAll(async () => { await db.destroy(); await new Promise((r) => mock.server.close(r)); });

async function setup(label) {
  const u = await registerUser(label);
  const biz = (await request(app).post('/api/businesses').set('Authorization', u.auth).send({ name: `${label} Co`, opening_cash_balance: 2500 })).body.business;
  const base = `/api/businesses/${biz.id}`;
  const ask = (question) => request(app).post(`${base}/copilot/ask`).set('Authorization', u.auth).send({ question });
  return { u, biz, base, ask };
}

describe('AI Copilot orchestration', () => {
  it('runs the forecast for a cash question and passes it to the answerer', async () => {
    const s = await setup('cp1');
    const res = await s.ask('Will I have enough cash next month?');
    expect(res.status).toBe(200);
    expect(res.body.text).toBe('mock answer');
    const sent = mock.state.lastAnswerRequest;
    expect(sent.intent).toBe('cash_forecast');
    expect(sent.business_id).toBe(Number(s.biz.id));
    expect(sent.forecast).toBeTruthy();                // forecast was computed and attached
    expect(sent.forecast.horizon_days).toBe(7);        // from the intent's horizon param
  });

  it('does not run ML models for plain ledger questions', async () => {
    const s = await setup('cp2');
    await s.ask('Which customer owes me the most?');
    expect(mock.state.calls.some((c) => c.path === '/v1/forecast')).toBe(false);
    expect(mock.state.lastAnswerRequest.forecast).toBeNull();
  });

  it('sends only the caller business id, never a client-supplied one', async () => {
    const a = await setup('cpA');
    const b = await setup('cpB');
    await a.ask('Which customer owes me the most?');
    expect(mock.state.lastAnswerRequest.business_id).toBe(Number(a.biz.id));
    expect(mock.state.lastAnswerRequest.business_id).not.toBe(Number(b.biz.id));
    // A forged body field is ignored because the business comes from the URL and access check.
    await request(app).post(`${a.base}/copilot/ask`).set('Authorization', a.u.auth)
      .send({ question: 'owes me', business_id: b.biz.id });
    expect(mock.state.lastAnswerRequest.business_id).toBe(Number(a.biz.id));
  });

  it('does not let another user ask questions about a business they do not own', async () => {
    const a = await setup('cpOwner');
    const intruder = await registerUser('cpIntruder');
    const res = await request(app).post(`${a.base}/copilot/ask`).set('Authorization', intruder.auth).send({ question: 'owes me' });
    expect(res.status).toBe(404);
    expect(mock.state.lastAnswerRequest).toBeNull();
  });

  it('rejects empty and overlong questions', async () => {
    const s = await setup('cp3');
    expect((await s.ask('   ')).status).toBe(400);
    expect((await s.ask('x'.repeat(501))).status).toBe(400);
  });

  it('still answers when the forecast model is down, with no forecast attached', async () => {
    const s = await setup('cp4');
    mock.state.failPaths = ['/v1/forecast'];
    const res = await s.ask('Will I have enough cash next month?');
    expect(res.status).toBe(200);
    expect(mock.state.lastAnswerRequest.forecast).toBeNull();
    mock.state.failPaths = [];
  });

  it('returns a clear error when the classifier itself is unavailable', async () => {
    const s = await setup('cp4b');
    mock.state.failNext = true; // the first AI call (the intent call) fails
    const res = await s.ask('Will I have enough cash next month?');
    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/AI service/);
  });

  it('requires login', async () => {
    const s = await setup('cp5');
    const res = await request(app).post(`${s.base}/copilot/ask`).send({ question: 'hi' });
    expect(res.status).toBe(401);
  });
});
