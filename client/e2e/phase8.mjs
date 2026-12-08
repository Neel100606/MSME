// Phase 8 browser check: alerts appear in the bell, can be checked and marked read.
// Requires API :4000, AI service :8000 (optional), Vite :5173.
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
    data: { email: `p8-${stamp}@example.com`, password: 'password123', full_name: 'P8 Owner' },
  });
  const { token } = await reg.json();
  const H = { Authorization: `Bearer ${token}` };
  const biz = (await (await ctx.request.post(`${API}/businesses`, { headers: H, data: { name: `Alerts Co ${stamp}`, opening_cash_balance: 50000 } })).json()).business;
  const B = `${API}/businesses/${biz.id}`;
  const cust = (await (await ctx.request.post(`${B}/customers`, { headers: H, data: { name: 'Lapsed Ltd' } })).json()).item;
  await ctx.request.post(`${B}/invoices`, { headers: H, data: {
    customer_id: cust.id, issue_date: daysFromToday(-40), due_date: daysFromToday(-9),
    lines: [{ description: 'Old', qty: 1, rate: 4500 }],
  } });

  await page.goto(`${BASE}/login`);
  await page.evaluate((t) => localStorage.setItem('msme_token', t), token);
  await page.goto(`${BASE}/b/${biz.id}`);

  await check('check now creates the overdue alert and the bell shows the count', async () => {
    await page.click('button[aria-label="Notifications"]');
    await page.click('button:has-text("Check now")');
    await page.waitForSelector('[data-testid=unread-count]:has-text("1")');
    await page.waitForSelector('[role=dialog] >> text=Overdue:');
    const text = await page.textContent('[role=dialog]');
    assert.match(text, /Lapsed Ltd owes ₹4,500\.00/);
  });

  await check('mark all read clears the unread count', async () => {
    await page.click('button:has-text("Mark all read")');
    await page.waitForSelector('[data-testid=unread-count]', { state: 'detached' });
  });

  await check('checking again does not duplicate the alert', async () => {
    await page.click('button:has-text("Check now")');
    await page.waitForTimeout(800);
    const items = await page.locator('[role=dialog] li:has-text("Overdue:")').count();
    assert.equal(items, 1);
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
