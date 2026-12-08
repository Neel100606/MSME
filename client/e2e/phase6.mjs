// Phase 6 browser check: forecast with a shortage, risk table, anomaly run.
// Requires API on :4000, the Python AI service on :8000, and Vite on :5173.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import assert from 'assert/strict';

const BASE = process.env.E2E_BASE || 'http://localhost:5173';
const API = process.env.E2E_API || 'http://localhost:4000/api';
const stamp = Date.now();
const daysFromToday = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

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
    data: { email: `p6-${stamp}@example.com`, password: 'password123', full_name: 'P6 Owner' },
  });
  const { token } = await reg.json();
  const H = { Authorization: `Bearer ${token}` };
  const biz = (await (await ctx.request.post(`${API}/businesses`, { headers: H, data: { name: `Insight Co ${stamp}`, opening_cash_balance: 1000 } })).json()).business;
  const B = `${API}/businesses/${biz.id}`;
  const cust = (await (await ctx.request.post(`${B}/customers`, { headers: H, data: { name: 'Late Payer Co' } })).json()).item;
  const sup = (await (await ctx.request.post(`${B}/suppliers`, { headers: H, data: { name: 'Steel Supplier' } })).json()).item;
  const cat = (await (await ctx.request.post(`${B}/expense-categories`, { headers: H, data: { name: 'Power' } })).json()).item;

  // A customer who pays late: one settled invoice paid 12 days after due.
  const old = (await (await ctx.request.post(`${B}/invoices`, { headers: H, data: { customer_id: cust.id, issue_date: daysFromToday(-60), due_date: daysFromToday(-40), lines: [{ description: 'Old', qty: 1, rate: 500 }] } })).json()).item;
  await ctx.request.post(`${B}/receipts`, { headers: H, data: { customer_id: cust.id, amount: 500, date: daysFromToday(-28), allocations: [{ doc_id: old.id, amount: 500 }] } });
  // Current overdue receivable.
  await ctx.request.post(`${B}/invoices`, { headers: H, data: { customer_id: cust.id, issue_date: daysFromToday(-50), due_date: daysFromToday(-10), lines: [{ description: 'Overdue', qty: 1, rate: 3000 }] } });
  // A large bill due soon, against a small balance: should trigger a shortage.
  await ctx.request.post(`${B}/bills`, { headers: H, data: { supplier_id: sup.id, issue_date: daysFromToday(-2), due_date: daysFromToday(4), lines: [{ description: 'Steel', qty: 10, rate: 800 }] } });
  // Normal power bills, then one large spike.
  for (let i = 0; i < 4; i++) {
    await ctx.request.post(`${B}/expenses`, { headers: H, data: { category_id: cat.id, amount: 4000 + i * 50, expense_date: daysFromToday(-20 - i * 30) } });
  }
  await ctx.request.post(`${B}/expenses`, { headers: H, data: { category_id: cat.id, amount: 60000, expense_date: daysFromToday(-1) } });

  await page.goto(`${BASE}/login`);
  await page.evaluate((t) => localStorage.setItem('msme_token', t), token);
  await page.goto(`${BASE}/b/${biz.id}/insights`);

  await check('forecast shows predicted figures and a shortage warning', async () => {
    await page.waitForSelector('text=Cash-flow forecast');
    await page.waitForSelector('[role=alert]:has-text("Shortage warning")', { timeout: 15000 });
    const text = await page.textContent('main');
    assert.match(text, /Predicted \(not actual\)/);
    assert.match(text, /Suggested|Chase overdue/);
  });

  await check('switching horizon re-runs the forecast', async () => {
    await page.click('button:has-text("90 days")');
    await page.waitForSelector('svg[role=img][aria-label="Projected cash balance"]');
  });

  await check('risk table flags the late payer with reasons', async () => {
    await page.waitForSelector('td:has-text("Late Payer Co")');
    const row = await page.locator('tr:has-text("Late Payer Co")').innerText();
    assert.match(row, /(High|Medium|Low)/);
    assert.match(row, /currently overdue|after due date|No late-payment/);
  });

  await check('anomaly check flags the ₹60,000 power bill for review', async () => {
    await page.click('button:has-text("Run check")');
    await page.waitForSelector('text=Unusual expenses (for review)');
    await page.waitForSelector('li:has-text("Expense #")', { timeout: 15000 });
    const text = await page.textContent('main');
    assert.match(text, /times|×/);
    assert.match(text, /not findings of wrongdoing/);
  });

  await check('the flag is persisted on the expense list', async () => {
    const items = (await (await ctx.request.get(`${B}/expenses`, { headers: H })).json()).items;
    assert.ok(items.some((e) => e.amount === 60000 && e.is_flagged === true));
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
