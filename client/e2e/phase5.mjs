// Phase 5 browser check: dashboard charts and overdue panel, plus report downloads.
// Requires API on :4000 and Vite on :5173.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import assert from 'assert/strict';
import fs from 'fs';

const BASE = process.env.E2E_BASE || 'http://localhost:5173';
const API = process.env.E2E_API || 'http://localhost:4000/api';
const stamp = Date.now();
const today = new Date().toISOString().slice(0, 10);

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push(['PASS', name]); }
  catch (e) { results.push(['FAIL', `${name}: ${e.message.split('\n')[0]}`]); }
};

try {
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  const reg = await ctx.request.post(`${API}/auth/register`, {
    data: { email: `p5-${stamp}@example.com`, password: 'password123', full_name: 'P5 Owner' },
  });
  const { token } = await reg.json();
  const H = { Authorization: `Bearer ${token}` };
  const biz = (await (await ctx.request.post(`${API}/businesses`, { headers: H, data: { name: `Dash Co ${stamp}` } })).json()).business;
  const B = `${API}/businesses/${biz.id}`;
  const customer = (await (await ctx.request.post(`${B}/customers`, { headers: H, data: { name: 'Overdue Ltd' } })).json()).item;
  const cat = (await (await ctx.request.post(`${B}/expense-categories`, { headers: H, data: { name: 'Transport' } })).json()).item;
  await ctx.request.post(`${B}/invoices`, { headers: H, data: {
    customer_id: customer.id, issue_date: '2025-01-01', due_date: '2025-01-31',
    lines: [{ description: 'Old order', qty: 1, rate: 7500 }],
  } });
  await ctx.request.post(`${B}/expenses`, { headers: H, data: { category_id: cat.id, amount: 1200, expense_date: today } });

  await page.goto(`${BASE}/login`);
  await page.evaluate((t) => localStorage.setItem('msme_token', t), token);
  await page.goto(`${BASE}/b/${biz.id}`);

  await check('home shows both charts and the overdue invoice', async () => {
    await page.waitForSelector('svg[role=img][aria-label="Income versus expenses by month"]');
    await page.waitForSelector('text=days overdue');
    const text = await page.textContent('section');
    assert.match(text, /Overdue Ltd/);
    assert.match(text, /₹7,500\.00/);
    const bars = await page.locator('svg[role=img] rect').count();
    assert.ok(bars >= 24, `expected at least 24 bars, got ${bars}`);
  });

  await check('chart bars expose their value on hover (accessible title)', async () => {
    const title = await page.locator('svg[aria-label="Income versus expenses by month"] rect title').first().textContent();
    assert.match(title, /^\d{4}-\d{2} · /);
  });

  await check('reports page downloads a CSV with the report filename', async () => {
    await page.goto(`${BASE}/b/${biz.id}/reports`);
    await page.waitForSelector('text=Monthly income and expense summary');
    const row = page.locator('li:has-text("Monthly income and expense summary")');
    const [dl] = await Promise.all([page.waitForEvent('download'), row.locator('button:has-text("CSV")').click()]);
    assert.match(dl.suggestedFilename(), /^income-expense-\d{4}-\d{2}-\d{2}\.csv$/);
    const body = fs.readFileSync(await dl.path(), 'utf8');
    assert.match(body, /Month,Sales \(revenue\)/);
  });

  await check('reports page downloads a valid PDF and Excel file', async () => {
    const row = page.locator('li:has-text("Customer outstanding balances")');
    const [pdf] = await Promise.all([page.waitForEvent('download'), row.locator('button:has-text("PDF")').click()]);
    assert.match(dl(pdf), /^customer-outstanding-.*\.pdf$/);
    const [xlsx] = await Promise.all([page.waitForEvent('download'), row.locator('button:has-text("XLSX")').click()]);
    assert.match(dl(xlsx), /\.xlsx$/);
    const head = fs.readFileSync(await xlsx.path()).subarray(0, 2).toString('ascii');
    assert.equal(head, 'PK');
  });

  await check('no uncaught JavaScript errors', async () => {
    assert.deepEqual(pageErrors, []);
  });
  await ctx.close();
} finally {
  await browser.close();
}

function dl(d) { return d.suggestedFilename(); }

let failed = 0;
for (const [status, name] of results) {
  console.log(`${status}  ${name}`);
  if (status === 'FAIL') failed++;
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
