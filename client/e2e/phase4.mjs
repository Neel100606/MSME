// Phase 4 browser check: upload a PNG to an invoice, see it listed, open it.
// Requires API on :4000 and Vite on :5173.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import assert from 'assert/strict';

const BASE = process.env.E2E_BASE || 'http://localhost:5173';
const API = process.env.E2E_API || 'http://localhost:4000/api';
const stamp = Date.now();
// 1x1 transparent PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push(['PASS', name]); }
  catch (e) { results.push(['FAIL', `${name}: ${e.message.split('\n')[0]}`]); }
};

try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  const reg = await ctx.request.post(`${API}/auth/register`, {
    data: { email: `p4-${stamp}@example.com`, password: 'password123', full_name: 'P4 Owner' },
  });
  const { token } = await reg.json();
  const H = { Authorization: `Bearer ${token}` };
  const biz = (await (await ctx.request.post(`${API}/businesses`, { headers: H, data: { name: `Docs Co ${stamp}` } })).json()).business;
  const B = `${API}/businesses/${biz.id}`;
  const customer = (await (await ctx.request.post(`${B}/customers`, { headers: H, data: { name: 'Doc Customer' } })).json()).item;
  await ctx.request.post(`${B}/invoices`, { headers: H, data: {
    customer_id: customer.id, issue_date: '2026-03-01', due_date: '2026-03-31',
    lines: [{ description: 'x', qty: 1, rate: 500 }],
  } });

  await page.goto(`${BASE}/login`);
  await page.evaluate((t) => localStorage.setItem('msme_token', t), token);
  await page.goto(`${BASE}/b/${biz.id}/documents`);

  await check('upload a PNG linked to an invoice', async () => {
    await page.waitForSelector('text=Upload a document');
    await page.selectOption('form select >> nth=0', 'invoice');
    await page.waitForSelector('form select >> nth=1 >> option:has-text("INV-00001")', { state: 'attached' });
    await page.selectOption('form select >> nth=1', { label: 'INV-00001' });
    await page.setInputFiles('input[type=file]', { name: 'invoice-receipt.png', mimeType: 'image/png', buffer: PNG });
    await page.click('button:has-text("Upload")');
    await page.waitForSelector('li:has-text("invoice-receipt.png")');
  });

  await check('the listed document shows the record it is linked to', async () => {
    const row = await page.locator('li:has-text("invoice-receipt.png")').innerText();
    assert.match(row, /Sales invoice #\d+/);
  });

  await check('open streams the stored file with the auth token', async () => {
    const [popup] = await Promise.all([
      ctx.waitForEvent('page'),
      page.click('li:has-text("invoice-receipt.png") button:has-text("open")'),
    ]);
    await popup.waitForLoadState('domcontentloaded').catch(() => {});
    assert.match(popup.url(), /^blob:/);
    await popup.close();
  });

  await check('a non-PDF/PNG/JPG file is refused by the API', async () => {
    const res = await ctx.request.post(`${B}/documents`, {
      headers: H,
      multipart: { entity_type: 'customer', entity_id: String(customer.id),
        file: { name: 'malware.pdf', mimeType: 'application/pdf', buffer: Buffer.from('MZ not a pdf') } },
    });
    assert.equal(res.status(), 400);
  });

  await check('no uncaught JavaScript errors', async () => {
    assert.deepEqual(pageErrors, []);
  });
  await ctx.close();
} finally {
  await browser.close();
}

let failed = 0;
for (const [status, name] of results) {
  console.log(`${status}  ${name}`);
  if (status === 'FAIL') failed++;
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
