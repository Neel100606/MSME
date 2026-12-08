// Phase 2 browser check: masters -> invoice -> receipt with allocation -> bill -> supplier payment -> summary.
// Requires API on :4000 and Vite on :5173.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import assert from 'assert/strict';

const BASE = process.env.E2E_BASE || 'http://localhost:5173';
const API = process.env.E2E_API || 'http://localhost:4000/api';
const stamp = Date.now();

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

  // Create user and business through the API, then drive the UI with the session token.
  const reg = await ctx.request.post(`${API}/auth/register`, {
    data: { email: `p2-${stamp}@example.com`, password: 'password123', full_name: 'P2 Owner' },
  });
  const { token } = await reg.json();
  const bizRes = await ctx.request.post(`${API}/businesses`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: `ABC Manufacturing ${stamp}`, opening_cash_balance: 10000 },
  });
  const bizId = (await bizRes.json()).business.id;
  await page.goto(`${BASE}/login`);
  await page.evaluate((t) => localStorage.setItem('msme_token', t), token);
  const go = (path) => page.goto(`${BASE}/b/${bizId}${path}`);

  await check('masters: add customer, material, supplier', async () => {
    await go('/customers');
    await page.fill('#customers-name', 'Acme Retail');
    await page.click('button:has-text("Save")');
    await page.waitForSelector('td:has-text("Acme Retail")');

    await go('/materials');
    await page.fill('#materials-name', 'Steel rods');
    await page.fill('#materials-unit', 'kg');
    await page.click('button:has-text("Save")');
    await page.waitForSelector('td:has-text("Steel rods")');

    await go('/suppliers');
    await page.fill('#suppliers-name', 'SteelCo');
    await page.click('button:has-text("Save")');
    await page.waitForSelector('td:has-text("SteelCo")');
  });

  await check('supplier maps the material it supplies, with price', async () => {
    await page.selectOption('select[aria-label="Supplier for materials"]', { label: 'SteelCo' });
    await page.waitForSelector('text=Materials from SteelCo');
    await page.locator('form select').last().selectOption({ label: 'Steel rods' });
    await page.fill('input[type=number]', '60');
    await page.click('button:has-text("Add / update")');
    await page.waitForSelector('li:has-text("Steel rods")');
  });

  await check('invoice totals are computed and shown (₹1,255.00)', async () => {
    await go('/invoices');
    await page.locator('form select').first().selectOption({ label: 'Acme Retail' });
    await page.locator('form select').nth(1).selectOption({ label: 'Steel rods' }); // material on line 1
    await page.locator('input[placeholder=Qty]').first().fill('10');
    await page.locator('input[placeholder="Rate ₹"]').first().fill('125.5');
    await page.click('button:has-text("Save")');
    await page.waitForSelector('td:has-text("INV-00001")');
    const row = await page.locator('tr:has-text("INV-00001")').innerText();
    assert.match(row, /₹1,255\.00/);
  });

  await check('receipt of ₹500 is settled against the invoice', async () => {
    await go('/receipts');
    await page.locator('form select').first().selectOption({ label: 'Acme Retail' });
    await page.fill('#pay-amount', '500');
    await page.waitForSelector('input[aria-label="Amount for INV-00001"]');
    await page.fill('input[aria-label="Amount for INV-00001"]', '500');
    await page.click('button:has-text("Record receipt")');
    await page.waitForSelector('td:has-text("Acme Retail") >> nth=0');
    const row = await page.locator('tbody tr:has-text("Acme Retail")').first().innerText();
    assert.match(row, /₹500\.00/);
  });

  await check('bill from SteelCo and partial supplier payment', async () => {
    await go('/bills');
    await page.locator('form select').first().selectOption({ label: 'SteelCo' });
    await page.locator('form select').nth(1).selectOption({ label: 'Steel rods' });
    await page.locator('input[placeholder=Qty]').first().fill('100');
    await page.locator('input[placeholder="Rate ₹"]').first().fill('60');
    await page.click('button:has-text("Save")');
    await page.waitForSelector('td:has-text("BILL-00001")');

    await go('/supplier-payments');
    await page.locator('form select').first().selectOption({ label: 'SteelCo' });
    await page.fill('#pay-amount', '2000');
    await page.waitForSelector('input[aria-label="Amount for BILL-00001"]');
    await page.fill('input[aria-label="Amount for BILL-00001"]', '2000');
    await page.click('button:has-text("Record payment")');
    await page.waitForSelector('tbody tr:has-text("SteelCo")');
  });

  await check('expense recorded against a category', async () => {
    await go('/masters');
    await page.fill('#expense-categories-name', 'Electricity');
    await page.click('button:has-text("Save")');
    await page.waitForSelector('td:has-text("Electricity")');
    await go('/expenses');
    await page.locator('form select').first().selectOption({ label: 'Electricity' });
    await page.fill('#exp-amount', '90000');
    await page.click('button:has-text("Save expense")');
    await page.waitForSelector('td:has-text("Electricity")');
  });

  await check('home shows revenue and cash as separate figures', async () => {
    await go('');
    await page.waitForSelector('text=Revenue (sales invoiced)');
    const text = await page.textContent('section');
    // Revenue: 1,255 sold. Cash in: 500. Receivables: 755. Payables: 6000 - 2000 = 4000.
    assert.match(text, /Sales invoiced₹1,255\.00/);
    assert.match(text, /Cash received₹500\.00/);
    assert.match(text, /Receivables \(customers owe you\)₹755\.00/);
    assert.match(text, /Payables \(you owe suppliers\)₹4,000\.00/);
    // Cash balance: 10,000 + 500 - 2,000 - 90,000 = -81,500
    assert.match(text, /Current cash balance-₹81,500\.00/);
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
