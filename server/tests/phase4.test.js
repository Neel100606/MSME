const fs = require('fs');
const path = require('path');
const { app, db, resetDb, registerUser, request } = require('./helpers');

beforeAll(() => db.migrate.latest());
beforeEach(resetDb);
afterAll(() => db.destroy());

// Minimal valid file headers. Enough for type detection; not full documents.
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 0x20)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 0)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 0)]);

async function setup(label) {
  const u = await registerUser(label);
  const biz = (await request(app).post('/api/businesses').set('Authorization', u.auth).send({ name: `${label} Co` })).body.business;
  const base = `/api/businesses/${biz.id}`;
  const post = (p, b) => request(app).post(`${base}${p}`).set('Authorization', u.auth).send(b);
  const customer = (await post('/customers', { name: 'Acme' })).body.item;
  const invoice = (await post('/invoices', {
    customer_id: customer.id, issue_date: '2026-03-01', due_date: '2026-03-31',
    lines: [{ description: 'x', qty: 1, rate: 100 }],
  })).body.item;
  const up = (buf, name, fields = {}) => request(app).post(`${base}/documents`)
    .set('Authorization', u.auth)
    .field('entity_type', fields.entity_type || 'invoice')
    .field('entity_id', String(fields.entity_id || invoice.id))
    .attach('file', buf, { filename: name, contentType: fields.contentType });
  return { u, biz, base, customer, invoice, up, get: (p) => request(app).get(`${base}${p}`).set('Authorization', u.auth) };
}

describe('document upload', () => {
  it('stores a PDF, links it to an invoice, and returns it intact', async () => {
    const s = await setup('up1');
    const res = await s.up(PDF, 'invoice-scan.pdf', { contentType: 'application/pdf' });
    expect(res.status).toBe(201);
    expect(res.body.item.mime_type).toBe('application/pdf');
    expect(res.body.item.entity_type).toBe('invoice');

    const list = await s.get(`/documents?entity_type=invoice&entity_id=${s.invoice.id}`);
    expect(list.body.items).toHaveLength(1);

    const file = await request(app).get(`${s.base}/documents/${res.body.item.id}/content`).set('Authorization', s.u.auth);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(Buffer.from(file.body), PDF)).toBe(0);
  });

  it('accepts PNG and JPEG by their real bytes', async () => {
    const s = await setup('up2');
    expect((await s.up(PNG, 'receipt.png', { contentType: 'image/png' })).status).toBe(201);
    expect((await s.up(JPG, 'bill.jpg', { contentType: 'image/jpeg' })).status).toBe(201);
  });

  it('rejects a file whose bytes do not match its claimed type (e.g. an executable renamed to .pdf)', async () => {
    const s = await setup('up3');
    const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200, 0)]); // Windows executable header
    const res = await s.up(exe, 'invoice.pdf', { contentType: 'application/pdf' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Only PDF, JPG and PNG/);
  });

  it('rejects an oversized file', async () => {
    const s = await setup('up4');
    const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(10 * 1024 * 1024 + 1, 0x20)]);
    const res = await s.up(big, 'huge.pdf', { contentType: 'application/pdf' });
    expect(res.status).toBe(413);
  });

  it('refuses to link a document to another business\'s record', async () => {
    const a = await setup('linkA');
    const b = await setup('linkB');
    const res = await b.up(PDF, 'x.pdf', { contentType: 'application/pdf', entity_id: a.invoice.id });
    expect(res.status).toBe(400);
  });

  it('refuses unknown entity types', async () => {
    const s = await setup('up5');
    const res = await s.up(PDF, 'x.pdf', { contentType: 'application/pdf', entity_type: 'user' });
    expect(res.status).toBe(400);
  });

  it('sanitises the original filename and never uses it as a storage path', async () => {
    const s = await setup('up6');
    const res = await s.up(PDF, '../../etc/passwd"evil.pdf', { contentType: 'application/pdf' });
    expect(res.status).toBe(201);
    expect(res.body.item.original_name).not.toContain('/');
    expect(res.body.item.original_name).not.toContain('"');
    const row = await db('documents').where({ id: res.body.item.id }).first();
    expect(row.storage_key).toMatch(new RegExp(`^${s.biz.id}/[0-9a-f-]+\\.pdf$`));
  });
});

describe('document access and deletion', () => {
  it("another user cannot download or delete a business's document", async () => {
    const a = await setup('accA');
    const b = await setup('accB');
    const doc = (await a.up(PDF, 'a.pdf', { contentType: 'application/pdf' })).body.item;
    const dl = await request(app).get(`${a.base}/documents/${doc.id}/content`).set('Authorization', b.u.auth);
    const rm = await request(app).delete(`${a.base}/documents/${doc.id}`).set('Authorization', b.u.auth);
    expect(dl.status).toBe(404);
    expect(rm.status).toBe(404);
    const still = await db('documents').where({ id: doc.id }).first();
    expect(still).toBeTruthy();
  });

  it('deleting a document removes both the row and the stored file', async () => {
    const s = await setup('del');
    const doc = (await s.up(PDF, 'd.pdf', { contentType: 'application/pdf' })).body.item;
    const row = await db('documents').where({ id: doc.id }).first();
    const storageRoot = require('../src/storage/localAdapter').root;
    const onDisk = path.join(storageRoot, row.storage_key);
    expect(fs.existsSync(onDisk)).toBe(true);

    expect((await request(app).delete(`${s.base}/documents/${doc.id}`).set('Authorization', s.u.auth)).status).toBe(204);
    expect(fs.existsSync(onDisk)).toBe(false);
    expect(await db('documents').where({ id: doc.id }).first()).toBeUndefined();
  });
});
