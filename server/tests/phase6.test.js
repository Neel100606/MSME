const { app, db, resetDb, registerUser, request } = require('./helpers');
const { startMock } = require('./mlMock');

let mock;
beforeAll(async () => {
  await db.migrate.latest();
  mock = await startMock();
});
beforeEach(async () => {
  await resetDb();
  mock.state.calls = [];
  mock.state.failNext = false;
});
afterAll(async () => {
  await db.destroy();
  await new Promise((r) => mock.server.close(r));
});

const daysFromToday = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

async function setup(label, opening = 10000) {
  const u = await registerUser(label);
  const biz = (await request(app).post('/api/businesses').set('Authorization', u.auth).send({ name: `${label} Co`, opening_cash_balance: opening })).body.business;
  const base = `/api/businesses/${biz.id}`;
  const post = (p, b) => request(app).post(`${base}${p}`).set('Authorization', u.auth).send(b);
  const get = (p) => request(app).get(`${base}${p}`).set('Authorization', u.auth);
  return { u, biz, base, post, get };
}

const lastCall = (path) => [...mock.state.calls].reverse().find((c) => c.path === path);

describe('cash forecast inputs', () => {
  it('sends the ledger balance, receivables shifted by payment history, and scheduled bills', async () => {
    const s = await setup('fc', 10000);
    const cust = (await s.post('/customers', { name: 'Slow Ltd' })).body.item;
    const sup = (await s.post('/suppliers', { name: 'Vendor' })).body.item;
    const cat = (await s.post('/expense-categories', { name: 'Rent' })).body.item;

    // History: an invoice due 20 days ago was paid 10 days after its due date (avg lateness = 10).
    const old = (await s.post('/invoices', { customer_id: cust.id, issue_date: daysFromToday(-60), due_date: daysFromToday(-40), lines: [{ description: 'a', qty: 1, rate: 1000 }] })).body.item;
    await s.post('/receipts', { customer_id: cust.id, amount: 1000, date: daysFromToday(-30), allocations: [{ doc_id: old.id, amount: 1000 }] });
    // Open receivable due in 5 days, and an open bill due in 3 days.
    await s.post('/invoices', { customer_id: cust.id, issue_date: daysFromToday(-1), due_date: daysFromToday(5), lines: [{ description: 'b', qty: 1, rate: 4000 }] });
    await s.post('/bills', { supplier_id: sup.id, issue_date: daysFromToday(-1), due_date: daysFromToday(3), lines: [{ description: 'c', qty: 1, rate: 2500 }] });
    await s.post('/expenses', { category_id: cat.id, amount: 900, expense_date: daysFromToday(-2) });

    const res = await s.get('/ml/cash-forecast?horizon=30');
    expect(res.status).toBe(200);

    const sent = lastCall('/v1/forecast').body;
    // 10000 opening + 1000 received - 900 expense = 10100 (no sales assumed in the committed view)
    expect(sent.opening_balance).toBe(10100);
    expect(sent.horizon_days).toBe(30);
    expect(sent.scheduled_payments).toHaveLength(1);
    expect(sent.scheduled_payments[0].amount).toBe(2500);
    expect(sent.expected_collections).toHaveLength(1);
    expect(sent.expected_collections[0].amount).toBe(4000);
    // Predicted pay date = due date + the customer's average lateness (10 days): 15 days from now, not 5.
    expect(sent.expected_collections[0].day).toBe(daysFromToday(15));
    expect(res.body.basis.expected_collections_total).toBe(4000);
    expect(Array.isArray(res.body.caveats)).toBe(true); // passed through from the model
  });

  it('never sends another business\'s balances or invoices to the model', async () => {
    const mine = await setup('fcA', 1000);
    const theirs = await setup('fcB', 999999);
    const c = (await theirs.post('/customers', { name: 'Other Co customer' })).body.item;
    await theirs.post('/invoices', { customer_id: c.id, issue_date: daysFromToday(0), due_date: daysFromToday(10), lines: [{ description: 'x', qty: 1, rate: 555555 }] });

    await mine.get('/ml/cash-forecast?horizon=7');
    const sent = lastCall('/v1/forecast').body;
    expect(sent.opening_balance).toBe(1000);
    expect(sent.expected_collections).toHaveLength(0);
    expect(JSON.stringify(sent)).not.toContain('555555');
    expect(JSON.stringify(sent)).not.toContain('Other Co customer');
  });

  it('sends the shared service token, never the user session token', async () => {
    const s = await setup('tok');
    await s.get('/ml/cash-forecast?horizon=7');
    const call = lastCall('/v1/forecast');
    expect(call.token).toBe(process.env.AI_SERVICE_TOKEN);
    expect(call.token).not.toBe(s.u.token);
  });

  it('rejects an unsupported horizon before calling the model', async () => {
    const s = await setup('hz');
    const res = await s.get('/ml/cash-forecast?horizon=15');
    expect(res.status).toBe(400);
    expect(lastCall('/v1/forecast')).toBeUndefined();
  });

  it('turns a model failure into a clear 503, not a crash', async () => {
    const s = await setup('down');
    mock.state.failNext = true;
    const res = await s.get('/ml/cash-forecast?horizon=7');
    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/AI service/);
  });

  it('requires login', async () => {
    const s = await setup('authml');
    const res = await request(app).get(`${s.base}/ml/cash-forecast`);
    expect(res.status).toBe(401);
  });
});

describe('customer delay risk', () => {
  it('sends per-customer payment features and returns the scored list', async () => {
    const s = await setup('risk');
    const late = (await s.post('/customers', { name: 'Late Co' })).body.item;
    await s.post('/invoices', { customer_id: late.id, issue_date: daysFromToday(-50), due_date: daysFromToday(-20), lines: [{ description: 'a', qty: 1, rate: 800 }] });
    const res = await s.get('/ml/customer-risk');
    expect(res.status).toBe(200);
    const sent = lastCall('/v1/delay-risk').body.customers[0];
    expect(sent.name).toBe('Late Co');
    expect(sent.overdue_invoice_count).toBe(1);
    expect(sent.overdue_amount).toBe(800);
    expect(sent.outstanding_amount).toBe(800);
    expect(res.body.items[0].risk_level).toBe('High');
  });
});

describe('expense anomalies', () => {
  it('stores is_flagged on flagged expenses and clears stale flags', async () => {
    const s = await setup('anom');
    const cat = (await s.post('/expense-categories', { name: 'Electricity' })).body.item;
    const normal = (await s.post('/expenses', { category_id: cat.id, amount: 4000, expense_date: daysFromToday(-3) })).body.item;
    const spike = (await s.post('/expenses', { category_id: cat.id, amount: 90000, expense_date: daysFromToday(-2) })).body.item;

    await s.get('/ml/expense-anomalies');
    const after = (await s.get('/expenses')).body.items;
    expect(after.find((e) => e.id === spike.id).is_flagged).toBe(true);
    expect(after.find((e) => e.id === normal.id).is_flagged).toBe(false);

    // Remove the big bill; the next run must clear its flag.
    await request(app).delete(`${s.base}/expenses/${spike.id}`).set('Authorization', s.u.auth);
    await s.get('/ml/expense-anomalies');
    expect((await s.get('/expenses')).body.items.some((e) => e.is_flagged)).toBe(false);
  });

  it('does not change flags belonging to another business', async () => {
    const a = await setup('anomA');
    const b = await setup('anomB');
    const catB = (await b.post('/expense-categories', { name: 'Rent' })).body.item;
    const bigB = (await b.post('/expenses', { category_id: catB.id, amount: 60000, expense_date: daysFromToday(-1) })).body.item;
    await b.get('/ml/expense-anomalies');
    expect((await b.get('/expenses')).body.items.find((e) => e.id === bigB.id).is_flagged).toBe(true);

    // Business A runs its own check; it must not clear B's flag.
    await a.get('/ml/expense-anomalies');
    expect((await b.get('/expenses')).body.items.find((e) => e.id === bigB.id).is_flagged).toBe(true);
  });
});
