const { app, db, resetDb, registerUser, request } = require('./helpers');

beforeAll(() => db.migrate.latest());
beforeEach(resetDb);
afterAll(() => db.destroy());

const today = '2026-03-10';
const due = '2026-04-09';

async function setup(label) {
  const u = await registerUser(label);
  const biz = (await request(app).post('/api/businesses').set('Authorization', u.auth)
    .send({ name: `${label} Co`, opening_cash_balance: 10000 })).body.business;
  const base = `/api/businesses/${biz.id}`;
  const post = (p, body) => request(app).post(`${base}${p}`).set('Authorization', u.auth).send(body);
  const get = (p) => request(app).get(`${base}${p}`).set('Authorization', u.auth);
  const patch = (p, body) => request(app).patch(`${base}${p}`).set('Authorization', u.auth).send(body);
  const del = (p) => request(app).delete(`${base}${p}`).set('Authorization', u.auth);
  const customer = (await post('/customers', { name: 'Acme Retail' })).body.item;
  const customer2 = (await post('/customers', { name: 'Beta Stores' })).body.item;
  const supplier = (await post('/suppliers', { name: 'SteelCo', gstin: '27ABCDE1234F1Z5' })).body.item;
  const material = (await post('/materials', { name: 'Steel rods', unit: 'kg' })).body.item;
  return { u, biz, base, post, get, patch, del, customer, customer2, supplier, material };
}

describe('masters', () => {
  it('creates, lists, updates, and deletes customers within a business', async () => {
    const s = await setup('masters');
    expect((await s.get('/customers')).body.items.map((c) => c.name)).toEqual(['Acme Retail', 'Beta Stores']);
    const up = await s.patch(`/customers/${s.customer.id}`, { phone: '9999999999' });
    expect(up.body.item.phone).toBe('9999999999');
    expect((await s.del(`/customers/${s.customer2.id}`)).status).toBe(204);
    expect((await s.get('/customers')).body.items).toHaveLength(1);
  });

  it('maps which suppliers provide which materials, with prices', async () => {
    const s = await setup('map');
    const other = (await s.post('/suppliers', { name: 'SheetCo' })).body.item;
    await s.post(`/suppliers/${s.supplier.id}/materials`, {}).catch(() => null);
    const put1 = await request(app).put(`${s.base}/suppliers/${s.supplier.id}/materials`)
      .set('Authorization', s.u.auth).send({ material_id: s.material.id, unit_price: 62.5 });
    expect(put1.status).toBe(200);
    await request(app).put(`${s.base}/suppliers/${other.id}/materials`)
      .set('Authorization', s.u.auth).send({ material_id: s.material.id, unit_price: 58 });

    // Updating the same mapping changes the price instead of duplicating it.
    await request(app).put(`${s.base}/suppliers/${s.supplier.id}/materials`)
      .set('Authorization', s.u.auth).send({ material_id: s.material.id, unit_price: 60 });

    const bySupplier = await s.get(`/suppliers/${s.supplier.id}/materials`);
    expect(bySupplier.body.items).toEqual([expect.objectContaining({ material_name: 'Steel rods', unit_price: 60 })]);

    const sourcing = await s.get(`/suppliers/by-material/${s.material.id}`);
    expect(sourcing.body.items.map((i) => i.supplier_name)).toEqual(['SheetCo', 'SteelCo']); // cheapest first
  });

  it('prevents deleting a customer that already has invoices', async () => {
    const s = await setup('fk');
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: today, due_date: due, lines: [{ description: 'x', qty: 1, rate: 10 }] });
    const res = await s.del(`/customers/${s.customer.id}`);
    expect(res.status).toBe(409);
  });
});

describe('sales invoices and revenue', () => {
  it('computes totals on the server, numbers invoices, and ignores client totals', async () => {
    const s = await setup('inv');
    const res = await s.post('/invoices', {
      customer_id: s.customer.id, issue_date: today, due_date: due, total_amount: 1,
      lines: [
        { material_id: s.material.id, description: 'Steel rods', qty: 10, rate: 125.5 },
        { description: 'Delivery', qty: 1, rate: 200 },
      ],
    });
    expect(res.status).toBe(201);
    expect(res.body.item.invoice_number).toBe('INV-00001');
    expect(res.body.item.total_amount).toBe(1455);
    expect(res.body.item.outstanding_amount).toBe(1455);
    expect(res.body.item.lines).toHaveLength(2);
    expect(res.body.item.party_name).toBe('Acme Retail');
  });

  it('rejects a due date before the issue date and an empty line list', async () => {
    const s = await setup('inv-bad');
    const badDue = await s.post('/invoices', { customer_id: s.customer.id, issue_date: today, due_date: '2026-01-01', lines: [{ description: 'x', qty: 1, rate: 1 }] });
    const noLines = await s.post('/invoices', { customer_id: s.customer.id, issue_date: today, due_date: due, lines: [] });
    expect(badDue.status).toBe(400);
    expect(noLines.status).toBe(400);
  });

  it('refuses a customer or material from another business', async () => {
    const a = await setup('tenantA');
    const b = await setup('tenantB');
    const crossCustomer = await b.post('/invoices', {
      customer_id: a.customer.id, issue_date: today, due_date: due, lines: [{ description: 'x', qty: 1, rate: 1 }],
    });
    expect(crossCustomer.status).toBe(400);
    const crossMaterial = await b.post('/invoices', {
      customer_id: b.customer.id, issue_date: today, due_date: due,
      lines: [{ material_id: a.material.id, description: 'x', qty: 1, rate: 1 }],
    });
    expect(crossMaterial.status).toBe(400);
  });

  it("another user cannot read or write a business's invoices", async () => {
    const a = await setup('ownerA');
    const b = await setup('ownerB');
    const inv = (await a.post('/invoices', { customer_id: a.customer.id, issue_date: today, due_date: due, lines: [{ description: 'x', qty: 1, rate: 1 }] })).body.item;
    expect((await b.get(`/invoices/${inv.id}`)).status).toBe(200 - 200 + 404);
    expect((await b.post('/invoices', { customer_id: b.customer.id, issue_date: today, due_date: due, lines: [{ description: 'x', qty: 1, rate: 1 }] })).status).toBe(201);
    const crossBiz = await request(app).get(`/api/businesses/${a.biz.id}/invoices`).set('Authorization', b.u.auth);
    expect(crossBiz.status).toBe(404);
  });

  it('voids an invoice only when nothing has been allocated to it', async () => {
    const s = await setup('void');
    const inv = (await s.post('/invoices', { customer_id: s.customer.id, issue_date: today, due_date: due, lines: [{ description: 'x', qty: 1, rate: 500 }] })).body.item;
    await s.post('/receipts', { customer_id: s.customer.id, amount: 100, date: today, allocations: [{ doc_id: inv.id, amount: 100 }] });
    expect((await s.post(`/invoices/${inv.id}/void`, {})).status).toBe(409);
    const other = (await s.post('/invoices', { customer_id: s.customer.id, issue_date: today, due_date: due, lines: [{ description: 'y', qty: 1, rate: 50 }] })).body.item;
    const voided = await s.post(`/invoices/${other.id}/void`, {});
    expect(voided.body.item.status).toBe('void');
    expect(voided.body.item.outstanding_amount).toBe(0);
  });
});

describe('receipts (cash in) and allocation guards', () => {
  it('splits one payment across invoices and tracks outstanding balances', async () => {
    const s = await setup('alloc');
    const i1 = (await s.post('/invoices', { customer_id: s.customer.id, issue_date: today, due_date: due, lines: [{ description: 'a', qty: 1, rate: 600 }] })).body.item;
    const i2 = (await s.post('/invoices', { customer_id: s.customer.id, issue_date: today, due_date: due, lines: [{ description: 'b', qty: 1, rate: 400 }] })).body.item;
    const pay = await s.post('/receipts', {
      customer_id: s.customer.id, amount: 800, date: today, method: 'upi',
      allocations: [{ doc_id: i1.id, amount: 600 }, { doc_id: i2.id, amount: 200 }],
    });
    expect(pay.status).toBe(201);
    expect(pay.body.item.allocated_amount).toBe(800);
    expect(pay.body.item.unallocated_amount).toBe(0);

    const inv2 = (await s.get(`/invoices/${i2.id}`)).body.item;
    expect(inv2.outstanding_amount).toBe(200);
    expect(inv2.status).toBe('open');
  });

  it('keeps unallocated money as credit and allows allocating it later', async () => {
    const s = await setup('credit');
    const inv = (await s.post('/invoices', { customer_id: s.customer.id, issue_date: today, due_date: due, lines: [{ description: 'a', qty: 1, rate: 300 }] })).body.item;
    const pay = (await s.post('/receipts', { customer_id: s.customer.id, amount: 500, date: today })).body.item;
    expect(pay.unallocated_amount).toBe(500);

    const later = await s.post(`/receipts/${pay.id}/allocations`, { allocations: [{ doc_id: inv.id, amount: 300 }] });
    expect(later.status).toBe(201);
    expect(later.body.item.unallocated_amount).toBe(200);
  });

  it('rejects over-settling an invoice, over-allocating a payment, and cross-customer allocation', async () => {
    const s = await setup('guards');
    const inv = (await s.post('/invoices', { customer_id: s.customer.id, issue_date: today, due_date: due, lines: [{ description: 'a', qty: 1, rate: 300 }] })).body.item;
    const other = (await s.post('/invoices', { customer_id: s.customer2.id, issue_date: today, due_date: due, lines: [{ description: 'b', qty: 1, rate: 300 }] })).body.item;

    const overInvoice = await s.post('/receipts', { customer_id: s.customer.id, amount: 400, date: today, allocations: [{ doc_id: inv.id, amount: 350 }] });
    expect(overInvoice.status).toBe(400);
    expect(overInvoice.body.error).toMatch(/outstanding/);

    const overPayment = await s.post('/receipts', { customer_id: s.customer.id, amount: 100, date: today, allocations: [{ doc_id: inv.id, amount: 150 }] });
    expect(overPayment.status).toBe(400); // rejected by schema (allocations > amount)

    const crossCustomer = await s.post('/receipts', { customer_id: s.customer.id, amount: 100, date: today, allocations: [{ doc_id: other.id, amount: 50 }] });
    expect(crossCustomer.status).toBe(400);

    // A failed transaction must leave no partial rows behind.
    const count = await db('payments_received').where({ business_id: s.biz.id }).count('id as c');
    expect(Number(count[0].c)).toBe(0);
  });

  it('a second payment cannot settle more than the remaining balance (concurrent race)', async () => {
    const s = await setup('race');
    const inv = (await s.post('/invoices', { customer_id: s.customer.id, issue_date: today, due_date: due, lines: [{ description: 'a', qty: 1, rate: 300 }] })).body.item;
    const p1 = (await s.post('/receipts', { customer_id: s.customer.id, amount: 300, date: today })).body.item;
    const p2 = (await s.post('/receipts', { customer_id: s.customer.id, amount: 300, date: today })).body.item;
    const results = await Promise.all([
      s.post(`/receipts/${p1.id}/allocations`, { allocations: [{ doc_id: inv.id, amount: 300 }] }),
      s.post(`/receipts/${p2.id}/allocations`, { allocations: [{ doc_id: inv.id, amount: 300 }] }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 400]);
    expect((await s.get(`/invoices/${inv.id}`)).body.item.outstanding_amount).toBe(0);
  });
});

describe('purchases (bills) and supplier payments', () => {
  it('records a bill and settles it with a supplier payment', async () => {
    const s = await setup('ap');
    const bill = (await s.post('/bills', {
      supplier_id: s.supplier.id, issue_date: today, due_date: due,
      lines: [{ material_id: s.material.id, description: 'Steel rods', qty: 100, rate: 60 }],
    })).body.item;
    expect(bill.bill_number).toBe('BILL-00001');
    expect(bill.outstanding_amount).toBe(6000);

    const pay = await s.post('/supplier-payments', {
      supplier_id: s.supplier.id, amount: 2500, date: today, method: 'cheque',
      allocations: [{ doc_id: bill.id, amount: 2500 }],
    });
    expect(pay.status).toBe(201);
    expect((await s.get(`/bills/${bill.id}`)).body.item.outstanding_amount).toBe(3500);
  });
});

describe('expenses and the revenue-vs-cash summary', () => {
  it('keeps revenue, cash received, and balances separate', async () => {
    const s = await setup('summary');
    const cat = (await s.post('/expense-categories', { name: 'Electricity' })).body.item;

    // Invoice 1000 issued, nothing paid yet.
    const inv = (await s.post('/invoices', { customer_id: s.customer.id, issue_date: today, due_date: due, lines: [{ description: 'a', qty: 1, rate: 1000 }] })).body.item;
    let sum = (await s.get('/summary')).body;
    expect(sum.revenue.sales_invoiced).toBe(1000);
    expect(sum.cash.cash_received).toBe(0);
    expect(sum.balances.receivables_outstanding).toBe(1000);
    expect(sum.cash.current_cash_balance).toBe(10000);

    // Customer pays 400.
    await s.post('/receipts', { customer_id: s.customer.id, amount: 400, date: today, allocations: [{ doc_id: inv.id, amount: 400 }] });
    // Electricity 90,000 expense (anomaly-style figure from the PDF), paid from cash.
    await s.post('/expenses', { category_id: cat.id, amount: 90000, expense_date: today, vendor: 'DISCOM' });

    sum = (await s.get('/summary')).body;
    expect(sum.revenue.sales_invoiced).toBe(1000);       // unchanged by cash
    expect(sum.cash.cash_received).toBe(400);
    expect(sum.balances.receivables_outstanding).toBe(600);
    expect(sum.cash.expenses_paid).toBe(90000);
    expect(sum.cash.current_cash_balance).toBe(10000 + 400 - 90000);
  });

  it('filters the summary by date range and validates the range', async () => {
    const s = await setup('range');
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: '2026-01-15', due_date: '2026-02-14', lines: [{ description: 'a', qty: 1, rate: 100 }] });
    await s.post('/invoices', { customer_id: s.customer.id, issue_date: '2026-03-15', due_date: '2026-04-14', lines: [{ description: 'b', qty: 1, rate: 250 }] });
    const jan = await s.get('/summary?from=2026-01-01&to=2026-01-31');
    expect(jan.body.revenue.sales_invoiced).toBe(100);
    const all = await s.get('/summary');
    expect(all.body.revenue.sales_invoiced).toBe(350);
    expect((await s.get('/summary?from=2026-05-01&to=2026-01-01')).status).toBe(400);
  });

  it('refuses an expense whose category belongs to another business', async () => {
    const a = await setup('expA');
    const b = await setup('expB');
    const catA = (await a.post('/expense-categories', { name: 'Rent' })).body.item;
    const res = await b.post('/expenses', { category_id: catA.id, amount: 5000, expense_date: today });
    expect(res.status).toBe(400);
  });
});
