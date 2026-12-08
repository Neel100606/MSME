const { app, db, resetDb, registerUser, request } = require('./helpers');
const { startMock } = require('./mlMock');
const { generate } = require('../src/modules/notifications/generator');

let mock;
beforeAll(async () => { await db.migrate.latest(); mock = await startMock(); });
beforeEach(async () => { await resetDb(); mock.state.failPaths = []; });
afterAll(async () => { await db.destroy(); await new Promise((r) => mock.server.close(r)); });

const daysFromToday = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

async function setup(label, opening = 100000) {
  const u = await registerUser(label);
  const biz = (await request(app).post('/api/businesses').set('Authorization', u.auth).send({ name: `${label} Co`, opening_cash_balance: opening })).body.business;
  const base = `/api/businesses/${biz.id}`;
  const post = (p, b) => request(app).post(`${base}${p}`).set('Authorization', u.auth).send(b);
  const get = (p) => request(app).get(`${base}${p}`).set('Authorization', u.auth);
  const customer = (await post('/customers', { name: 'Acme' })).body.item;
  const supplier = (await post('/suppliers', { name: 'SteelCo' })).body.item;
  return { u, biz, base, post, get, customer, supplier, refresh: () => request(app).post(`${base}/notifications/refresh`).set('Authorization', u.auth) };
}

describe('alerts from the ledger', () => {
  it('creates due-soon and overdue invoice alerts, but not for invoices due later', async () => {
    const s = await setup('inv');
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: daysFromToday(-20), due_date: daysFromToday(-2), lines: [{ description: 'a', qty: 1, rate: 500 }] });
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: daysFromToday(-1), due_date: daysFromToday(2), lines: [{ description: 'b', qty: 1, rate: 700 }] });
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: daysFromToday(0), due_date: daysFromToday(30), lines: [{ description: 'c', qty: 1, rate: 900 }] });
    await s.refresh();
    const items = (await s.get('/notifications')).body.items;
    const types = items.map((n) => n.type).sort();
    expect(types).toEqual(['invoice_due_soon', 'invoice_overdue']);
    expect(items.find((n) => n.type === 'invoice_overdue').message).toMatch(/Acme owes ₹500\.00/);
  });

  it('alerts on supplier bills due within three days', async () => {
    const s = await setup('bill');
    await s.post('/bills', { supplier_id: s.supplier.id, issue_date: daysFromToday(-5), due_date: daysFromToday(2), lines: [{ description: 'x', qty: 1, rate: 1200 }] });
    await s.post('/bills', { supplier_id: s.supplier.id, issue_date: daysFromToday(-5), due_date: daysFromToday(20), lines: [{ description: 'y', qty: 1, rate: 3000 }] });
    await s.refresh();
    const items = (await s.get('/notifications')).body.items.filter((n) => n.type === 'bill_due_soon');
    expect(items).toHaveLength(1);
    expect(items[0].message).toMatch(/₹1,200\.00/);
  });

  it('alerts on expenses the anomaly check flagged', async () => {
    const s = await setup('exp');
    const cat = (await s.post('/expense-categories', { name: 'Power' })).body.item;
    const big = (await s.post('/expenses', { category_id: cat.id, amount: 60000, expense_date: daysFromToday(-1), vendor: 'DISCOM' })).body.item;
    await db('expenses').where({ id: big.id }).update({ is_flagged: true });
    await s.refresh();
    const n = (await s.get('/notifications')).body.items.find((x) => x.type === 'unusual_expense');
    expect(n.message).toMatch(/₹60,000\.00 \(DISCOM\)/);
    expect(n.message).toMatch(/Check it when you can/);
  });

  it('raises a predicted cash-shortage alert from the forecast, labelled as a prediction', async () => {
    const s = await setup('short', 1000);
    await s.post('/bills', { supplier_id: s.supplier.id, issue_date: daysFromToday(-1), due_date: daysFromToday(5), lines: [{ description: 'big', qty: 1, rate: 5000 }] });
    await s.refresh();
    const n = (await s.get('/notifications')).body.items.find((x) => x.type === 'cash_shortage');
    expect(n).toBeTruthy();
    expect(n.message).toMatch(/\(predicted\)/);
  });

  it('a down AI service does not stop the other alerts', async () => {
    const s = await setup('down');
    mock.state.failPaths = ['/v1/forecast'];
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: daysFromToday(-20), due_date: daysFromToday(-2), lines: [{ description: 'a', qty: 1, rate: 500 }] });
    const res = await s.refresh();
    expect(res.status).toBe(200);
    expect((await s.get('/notifications')).body.items.some((n) => n.type === 'invoice_overdue')).toBe(true);
  });

  it('creates a monthly summary on the first of the month for the month that just ended', async () => {
    const s = await setup('monthly');
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: '2026-06-10', due_date: '2026-07-10', lines: [{ description: 'a', qty: 1, rate: 4200 }] });
    await generate(s.biz.id, { now: new Date('2026-06-15T00:00:00Z') });
    expect((await s.get('/notifications')).body.items.some((n) => n.type === 'monthly_summary')).toBe(false);
    await generate(s.biz.id, { now: new Date('2026-07-01T06:00:00Z') });
    const summary = (await s.get('/notifications')).body.items.find((n) => n.type === 'monthly_summary');
    expect(summary.title).toBe('Summary ready: 2026-06');
    expect(summary.message).toMatch(/Sales invoiced ₹4,200\.00/);
  });
});

describe('notification lifecycle', () => {
  it('running the check twice never creates duplicates', async () => {
    const s = await setup('dedupe');
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: daysFromToday(-20), due_date: daysFromToday(-2), lines: [{ description: 'a', qty: 1, rate: 500 }] });
    const first = await s.refresh();
    const second = await s.refresh();
    expect(first.body.created).toBeGreaterThan(0);
    expect(second.body.created).toBe(0);
    const items = (await s.get('/notifications')).body.items;
    expect(new Set(items.map((n) => n.title)).size).toBe(items.length);
  });

  it('tracks unread counts; marking read updates them', async () => {
    const s = await setup('read');
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: daysFromToday(-20), due_date: daysFromToday(-2), lines: [{ description: 'a', qty: 1, rate: 500 }] });
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: daysFromToday(-20), due_date: daysFromToday(-1), lines: [{ description: 'b', qty: 1, rate: 600 }] });
    await s.refresh();
    let list = (await s.get('/notifications')).body;
    expect(list.unread).toBe(2);
    await request(app).post(`${s.base}/notifications/${list.items[0].id}/read`).set('Authorization', s.u.auth);
    list = (await s.get('/notifications')).body;
    expect(list.unread).toBe(1);
    await request(app).post(`${s.base}/notifications/read-all`).set('Authorization', s.u.auth);
    expect((await s.get('/notifications')).body.unread).toBe(0);
  });

  it("another user cannot see or mark a business's notifications", async () => {
    const a = await setup('nA');
    const b = await setup('nB');
    await a.post('/invoices', { customer_id: a.customer.id, issue_date: daysFromToday(-20), due_date: daysFromToday(-2), lines: [{ description: 'a', qty: 1, rate: 500 }] });
    await a.refresh();
    const aId = (await a.get('/notifications')).body.items[0].id;
    expect((await b.get('/notifications')).body.items).toEqual([]);
    const cross = await request(app).post(`${a.base}/notifications/${aId}/read`).set('Authorization', b.u.auth);
    expect(cross.status).toBe(404);
    expect((await a.get('/notifications')).body.unread).toBe(1);
  });
});
