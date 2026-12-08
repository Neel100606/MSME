const { app, db, resetDb, registerUser, request } = require('./helpers');
const { bucketFor } = require('../src/modules/aging/service');

beforeAll(() => db.migrate.latest());
beforeEach(resetDb);
afterAll(() => db.destroy());

const AS_OF = '2026-06-30';
const daysBefore = (n) => {
  const d = new Date(`${AS_OF}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

async function setup(label) {
  const u = await registerUser(label);
  const biz = (await request(app).post('/api/businesses').set('Authorization', u.auth).send({ name: `${label} Co` })).body.business;
  const base = `/api/businesses/${biz.id}`;
  const post = (p, b) => request(app).post(`${base}${p}`).set('Authorization', u.auth).send(b);
  const get = (p) => request(app).get(`${base}${p}`).set('Authorization', u.auth);
  const customer = (await post('/customers', { name: 'Late Payer' })).body.item;
  const supplier = (await post('/suppliers', { name: 'Vendor' })).body.item;
  return { u, biz, base, post, get, customer, supplier };
}

// Invoice whose due date is `overdue` days before AS_OF (negative = not yet due).
const invoice = (s, customerId, amount, overdue) => s.post('/invoices', {
  customer_id: customerId,
  issue_date: daysBefore(overdue + 30),
  due_date: daysBefore(overdue),
  lines: [{ description: 'goods', qty: 1, rate: amount }],
});

describe('bucket boundaries', () => {
  it('maps days overdue to the PDF aging buckets', () => {
    expect(bucketFor(-1)).toBe('not_due');
    expect(bucketFor(0)).toBe('0_30');
    expect(bucketFor(30)).toBe('0_30');
    expect(bucketFor(31)).toBe('31_60');
    expect(bucketFor(60)).toBe('31_60');
    expect(bucketFor(61)).toBe('61_90');
    expect(bucketFor(90)).toBe('61_90');
    expect(bucketFor(91)).toBe('90_plus');
  });
});

describe('receivables aging', () => {
  it('buckets outstanding balances, net of partial payments, as of a date', async () => {
    const s = await setup('ar');
    await invoice(s, s.customer.id, 1000, -5);
    await invoice(s, s.customer.id, 2000, 10);
    const d45 = (await invoice(s, s.customer.id, 3000, 45)).body.item;
    await invoice(s, s.customer.id, 4000, 120);
    // Pay 500 against the 45-day invoice; it should move its remaining 2,500 in the 31–60 bucket.
    await s.post('/receipts', { customer_id: s.customer.id, amount: 500, date: AS_OF, allocations: [{ doc_id: d45.id, amount: 500 }] });

    const res = await s.get(`/aging?type=receivable&as_of=${AS_OF}`);
    expect(res.status).toBe(200);
    expect(res.body.buckets).toEqual({ not_due: 1000, '0_30': 2000, '31_60': 2500, '61_90': 0, '90_plus': 4000 });
    expect(res.body.total).toBe(9500);
    expect(res.body.parties[0].party_name).toBe('Late Payer');
    expect(res.body.parties[0].oldest_days_overdue).toBe(120);
  });

  it('excludes fully paid and voided invoices', async () => {
    const s = await setup('ar2');
    const paid = (await invoice(s, s.customer.id, 800, 40)).body.item;
    await s.post('/receipts', { customer_id: s.customer.id, amount: 800, date: AS_OF, allocations: [{ doc_id: paid.id, amount: 800 }] });
    const voided = (await invoice(s, s.customer.id, 900, 100)).body.item;
    await s.post(`/invoices/${voided.id}/void`, {});
    const res = await s.get(`/aging?type=receivable&as_of=${AS_OF}`);
    expect(res.body.total).toBe(0);
    expect(res.body.documents).toEqual([]);
  });

  it('gives a different answer for a different as-of date (aging moves with time)', async () => {
    const s = await setup('ar3');
    await invoice(s, s.customer.id, 1000, 0); // due on AS_OF
    const sameDay = await s.get(`/aging?type=receivable&as_of=${AS_OF}`);
    const later = await s.get('/aging?type=receivable&as_of=2026-08-30'); // 61 days later
    expect(sameDay.body.buckets['0_30']).toBe(1000);
    expect(later.body.buckets['61_90']).toBe(1000);
  });
});

describe('payables aging', () => {
  it('ages supplier bills and respects supplier payments', async () => {
    const s = await setup('ap');
    const bill = (await s.post('/bills', {
      supplier_id: s.supplier.id, issue_date: daysBefore(80), due_date: daysBefore(50),
      lines: [{ description: 'steel', qty: 10, rate: 100 }],
    })).body.item;
    await s.post('/supplier-payments', { supplier_id: s.supplier.id, amount: 300, date: AS_OF, allocations: [{ doc_id: bill.id, amount: 300 }] });
    const res = await s.get(`/aging?type=payable&as_of=${AS_OF}`);
    expect(res.body.buckets['31_60']).toBe(700);
    expect(res.body.total).toBe(700);
    expect(res.body.parties[0].party_name).toBe('Vendor');
  });

  it('defaults to today when as_of is omitted', async () => {
    const s = await setup('ap-default');
    const res = await s.get('/aging?type=receivable');
    expect(res.status).toBe(200);
    expect(res.body.as_of).toBe(new Date().toISOString().slice(0, 10));
  });

  it('rejects an invalid type or date', async () => {
    const s = await setup('ap-bad');
    expect((await s.get('/aging?type=nope')).status).toBe(400);
    expect((await s.get('/aging?as_of=yesterday')).status).toBe(400);
  });

  it("does not show another business's balances", async () => {
    const a = await setup('agingA');
    const b = await setup('agingB');
    await invoice(a, a.customer.id, 5000, 20);
    const res = await b.get(`/aging?type=receivable&as_of=${AS_OF}`);
    expect(res.body.total).toBe(0);
    const crossBiz = await request(app).get(`/api/businesses/${a.biz.id}/aging`).set('Authorization', b.u.auth);
    expect(crossBiz.status).toBe(404);
  });
});
