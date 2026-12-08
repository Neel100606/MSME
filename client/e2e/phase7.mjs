// Phase 7 browser check: the Copilot answers from real data, labels actual vs predicted,
// and declines what-if questions. Requires API :4000, AI service :8000, Vite :5173.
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
    data: { email: `p7-${stamp}@example.com`, password: 'password123', full_name: 'P7 Owner' },
  });
  const { token } = await reg.json();
  const H = { Authorization: `Bearer ${token}` };
  const biz = (await (await ctx.request.post(`${API}/businesses`, { headers: H, data: { name: `Copilot Co ${stamp}`, opening_cash_balance: 20000 } })).json()).business;
  const B = `${API}/businesses/${biz.id}`;
  const acme = (await (await ctx.request.post(`${B}/customers`, { headers: H, data: { name: 'Acme Retail' } })).json()).item;
  const beta = (await (await ctx.request.post(`${B}/customers`, { headers: H, data: { name: 'Beta Stores' } })).json()).item;
  await ctx.request.post(`${B}/invoices`, { headers: H, data: { customer_id: acme.id, issue_date: daysFromToday(-20), due_date: daysFromToday(-5), lines: [{ description: 'a', qty: 1, rate: 9000 }] } });
  await ctx.request.post(`${B}/invoices`, { headers: H, data: { customer_id: beta.id, issue_date: daysFromToday(-10), due_date: daysFromToday(20), lines: [{ description: 'b', qty: 1, rate: 3000 }] } });

  await page.goto(`${BASE}/login`);
  await page.evaluate((t) => localStorage.setItem('msme_token', t), token);
  await page.goto(`${BASE}/b/${biz.id}/copilot`);

  const ask = async (q) => {
    await page.fill('input[aria-label="Your question"]', q);
    await page.click('button:has-text("Ask")');
    await page.waitForFunction((n) => document.querySelectorAll('.bg-slate-100 p').length >= n, await page.locator('.bg-slate-100 p').count() + 1, { timeout: 20000 });
    await page.waitForSelector('text=Thinking…', { state: 'detached', timeout: 20000 }).catch(() => {});
    const bubbles = page.locator('.bg-slate-100');
    return bubbles.nth((await bubbles.count()) - 1).innerText();
  };

  await check('"who owes me the most" answers from the ledger with the real figure', async () => {
    const text = await ask('Which customer owes me the most?');
    assert.match(text, /Acme Retail owes you the most: ₹9,000\.00/);
    // The badge is styled uppercase, and innerText reports that, so match case-insensitively.
    assert.match(text, /actual/i);
  });

  await check('a cash question returns predicted figures clearly labelled', async () => {
    const text = await ask('Will I have enough cash next month?');
    assert.match(text, /cash balance today is ₹20,000\.00 \(actual\)/i);
    assert.match(text, /\(predicted\)/i);
    assert.match(text, /predicted/i);
  });

  await check('a what-if question is declined rather than guessed', async () => {
    const text = await ask('What if Acme Retail pays 15 days late?');
    assert.match(text, /not supported yet/);
  });

  await check('an unknown question gets the list of things it can answer', async () => {
    const text = await ask('tell me a joke');
    assert.match(text, /I can answer questions about your ledger/);
  });

  await check('suggestion chips submit a question', async () => {
    await page.click('button:has-text("What is my current cash balance?")');
    await page.waitForSelector('text=Your cash balance today is');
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
