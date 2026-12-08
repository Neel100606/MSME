const { app, db, resetDb, registerUser, request } = require('./helpers');

beforeAll(() => db.migrate.latest());
beforeEach(resetDb);
afterAll(() => db.destroy());

const todayStr = () => new Date().toISOString().slice(0, 10);

async function setup(label) {
  const u = await registerUser(label);
  const biz = (await request(app).post('/api/businesses').set('Authorization', u.auth).send({ name: `${label}, Co` })).body.business;
  const base = `/api/businesses/${biz.id}`;
  const post = (p, b) => request(app).post(`${base}${p}`).set('Authorization', u.auth).send(b);
  const get = (p) => request(app).get(`${base}${p}`).set('Authorization', u.auth);
  const raw = (p) => request(app).get(`${base}${p}`).set('Authorization', u.auth).buffer(true).parse((res, cb) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  const customer = (await post('/customers', { name: 'Acme' })).body.item;
  const supplier = (await post('/suppliers', { name: 'SteelCo' })).body.item;
  const category = (await post('/expense-categories', { name: 'Transport, local' })).body.item;
  return { u, biz, base, post, get, raw, customer, supplier, category };
}

describe('dashboard', () => {
  it('monthly series keeps revenue, cash, and expenses in separate columns', async () => {
    const s = await setup('dash');
    const today = todayStr();
    const inv = (await s.post('/invoices', { customer_id: s.customer.id, issue_date: today, due_date: today, lines: [{ description: 'a', qty: 1, rate: 1000 }] })).body.item;
    await s.post('/receipts', { customer_id: s.customer.id, amount: 400, date: today, allocations: [{ doc_id: inv.id, amount: 400 }] });
    await s.post('/expenses', { category_id: s.category.id, amount: 250, expense_date: today });

    const res = await s.get('/dashboard/monthly?months=6');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(6);
    const current = res.body.items[res.body.items.length - 1];
    expect(current.month).toBe(today.slice(0, 7));
    expect(current.revenue).toBe(1000);
    expect(current.cash_in).toBe(400);
    expect(current.expenses).toBe(250);
    expect(res.body.items.slice(0, -1).every((m) => m.revenue === 0)).toBe(true);
  });

  it('overdue panel lists past-due receivables, most overdue first', async () => {
    const s = await setup('overdue');
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: '2025-01-01', due_date: '2025-01-31', lines: [{ description: 'old', qty: 1, rate: 300 }] });
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: '2025-06-01', due_date: '2025-06-30', lines: [{ description: 'newer', qty: 1, rate: 200 }] });
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: todayStr(), due_date: '2099-01-01', lines: [{ description: 'future', qty: 1, rate: 999 }] });
    const res = await s.get('/dashboard/overdue');
    expect(res.body.items.map((i) => i.outstanding)).toEqual([300, 200]);
    expect(res.body.items[0].days_overdue).toBeGreaterThan(res.body.items[1].days_overdue);
  });
});

describe('reports', () => {
  it('lists the available reports', async () => {
    const s = await setup('list');
    const res = await s.get('/reports');
    expect(res.body.items.map((r) => r.key)).toEqual(expect.arrayContaining(['income-expense', 'customer-outstanding', 'supplier-payables', 'expense-breakdown']));
  });

  it('CSV export has headers, escaped values, a totals row, and a UTF-8 BOM', async () => {
    const s = await setup('csv');
    const today = todayStr();
    await s.post('/expenses', { category_id: s.category.id, amount: 1500.5, expense_date: today });
    const res = await s.raw('/reports/expense-breakdown?format=csv');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="expense-breakdown-\d{4}-\d{2}-\d{2}\.csv"/);
    const text = res.body.toString('utf8');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain('Category,Entries,Amount');
    expect(text).toContain('"Transport, local",1,1500.50'); // comma inside the value is quoted
    expect(text).toMatch(/Total,,1500\.50|Total,1,1500\.50/);
  });

  it('CSV neutralises spreadsheet formula injection in names', async () => {
    const s = await setup('inj');
    await s.post('/expense-categories', { name: '=HYPERLINK("http://x","click")' });
    const cats = (await s.get('/expense-categories')).body.items;
    const injected = cats.find((c) => c.name.startsWith('='));
    await s.post('/expenses', { category_id: injected.id, amount: 10, expense_date: todayStr() });
    const text = (await s.raw('/reports/expense-breakdown?format=csv')).body.toString('utf8');
    expect(text).not.toMatch(/(^|\r\n)=HYPERLINK/);
    expect(text).toContain("'=HYPERLINK");
  });

  it('Excel export is a real .xlsx (zip container)', async () => {
    const s = await setup('xlsx');
    const res = await s.raw('/reports/income-expense?format=xlsx');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/spreadsheetml/);
    expect(res.body.subarray(0, 2).toString('ascii')).toBe('PK');
    expect(res.body.length).toBeGreaterThan(1000);
  });

  it('PDF export is a real PDF', async () => {
    const s = await setup('pdf');
    const res = await s.raw('/reports/customer-outstanding?format=pdf&as_of=2026-06-30');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.body.subarray(0, 4).toString('ascii')).toBe('%PDF');
  });

  it('income-expense totals equal the dashboard monthly sums (one source of truth)', async () => {
    const s = await setup('consistent');
    const today = todayStr();
    const inv = (await s.post('/invoices', { customer_id: s.customer.id, issue_date: today, due_date: today, lines: [{ description: 'a', qty: 3, rate: 333.33 }] })).body.item;
    await s.post('/receipts', { customer_id: s.customer.id, amount: 500, date: today, allocations: [{ doc_id: inv.id, amount: 500 }] });
    await s.post('/expenses', { category_id: s.category.id, amount: 120.1, expense_date: today });

    const monthly = (await s.get('/dashboard/monthly?months=12')).body.items;
    const reportJson = await s.get('/reports/income-expense?format=csv');
    expect(reportJson.status).toBe(200);
    const sumRevenue = monthly.reduce((t, m) => t + m.revenue, 0);
    const sumCashIn = monthly.reduce((t, m) => t + m.cash_in, 0);
    const csv = (await s.raw('/reports/income-expense?format=csv')).body.toString('utf8');
    const totalLine = csv.trim().split(/\r?\n/).pop();
    const cols = totalLine.split(',');
    expect(Number(cols[1])).toBeCloseTo(sumRevenue, 2);
    expect(Number(cols[2])).toBeCloseTo(sumCashIn, 2);
  });

  it('rejects an unknown report, a bad format, and another business\'s report', async () => {
    const a = await setup('repA');
    const b = await setup('repB');
    expect((await a.get('/reports/nope?format=csv')).status).toBe(404);
    expect((await a.get('/reports/income-expense?format=doc')).status).toBe(400);
    const cross = await request(app).get(`/api/businesses/${a.biz.id}/reports/income-expense?format=csv`).set('Authorization', b.u.auth);
    expect(cross.status).toBe(404);
  });
});
