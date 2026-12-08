// Phase 3 browser check: overdue invoice and bill appear in the right aging buckets.
// Requires API on :4000 and Vite on :5173.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import assert from 'assert/strict';

const BASE = process.env.E2E_BASE || 'http://localhost:5173';
const API = process.env.E2E_API || 'http://localhost:4000/api';
const stamp = Date.now();
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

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
    data: { email: `p3-${stamp}@example.com`, password: 'password123', full_name: 'P3 Owner' },
  });
  const { token } = await reg.json();
  const H = { Authorization: `Bearer ${token}` };
  const biz = (await (await ctx.request.post(`${API}/businesses`, { headers: H, data: { name: `Aging Co ${stamp}` } })).json()).business;
  const B = `${API}/businesses/${biz.id}`;
  const customer = (await (await ctx.request.post(`${B}/customers`, { headers: H, data: { name: 'Slow Payer' } })).json()).item;
  const supplier = (await (await ctx.request.post(`${B}/suppliers`, { headers: H, data: { name: 'Vendor Ltd' } })).json()).item;

  // Invoice 45 days overdue (31–60 bucket): ₹10,000.
  await ctx.request.post(`${B}/invoices`, { headers: H, data: {
    customer_id: customer.id, issue_date: daysAgo(75), due_date: daysAgo(45),
    lines: [{ description: 'Steel', qty: 1, rate: 10000 }],
  } });
  // Bill 100 days overdue (90+ bucket): ₹4,000.
  await ctx.request.post(`${B}/bills`, { headers: H, data: {
    supplier_id: supplier.id, issue_date: daysAgo(130), due_date: daysAgo(100),
    lines: [{ description: 'Sheets', qty: 1, rate: 4000 }],
  } });

  await page.goto(`${BASE}/login`);
  await page.evaluate((t) => localStorage.setItem('msme_token', t), token);
  await page.goto(`${BASE}/b/${biz.id}/aging`);

  await check('receivables aging puts a 45-day-overdue invoice in 31–60 days', async () => {
    await page.waitForSelector('text=Aging analysis');
    await page.waitForSelector('td:has-text("Slow Payer")');
    const cards = await page.textContent('main');
    assert.match(cards, /31–60 days₹10,000\.00/);
    assert.match(cards, /Total₹10,000\.00/);
  });

  await check('switching to payables shows the 100-day bill in 90+ days', async () => {
    await page.click('button:has-text("Payables")');
    await page.waitForSelector('td:has-text("Vendor Ltd")');
    const cards = await page.textContent('main');
    assert.match(cards, /90\+ days₹4,000\.00/);
  });

  await check('a payment reduces the aging balance on the page', async () => {
    const invoices = await (await ctx.request.get(`${B}/invoices`, { headers: H })).json();
    const inv = invoices.items[0];
    await ctx.request.post(`${B}/receipts`, { headers: H, data: {
      customer_id: customer.id, amount: 10000, date: daysAgo(0),
      allocations: [{ doc_id: inv.id, amount: 10000 }],
    } });
    await page.click('button:has-text("Receivables")');
    await page.reload();
    await page.waitForSelector('text=Aging analysis');
    await page.waitForSelector('text=Nothing outstanding');
    assert.match(await page.textContent('main'), /Total₹0\.00/);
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
