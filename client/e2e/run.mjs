// End-to-end Phase 1 check: register -> create two businesses -> switch -> isolation.
// Requires API on :4000 (with test DB) and Vite on :5173. Run via: npm run test:e2e
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import assert from 'assert/strict';

const BASE = process.env.E2E_BASE || 'http://localhost:5173';
const API = process.env.E2E_API || 'http://localhost:4000/api';
const stamp = Date.now();
const email = `e2e${stamp}@example.com`;
const other = `e2eother${stamp}@example.com`;

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push(['PASS', name]); }
  catch (e) { results.push(['FAIL', `${name}: ${e.message}`]); }
};

try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await check('unauthenticated visit redirects to /login', async () => {
    await page.goto(`${BASE}/businesses`);
    await page.waitForURL('**/login');
  });

  await check('register creates account and lands on businesses page', async () => {
    await page.goto(`${BASE}/register`);
    await page.fill('#full_name', 'E2E Owner');
    await page.fill('#email', email);
    await page.fill('#password', 'password123');
    await page.click('button:has-text("Create account")');
    await page.waitForURL('**/businesses');
    await page.waitForSelector('text=Your businesses');
  });

  await check('create first business (ABC Manufacturing) with GSTIN', async () => {
    await page.fill('#biz-name', 'ABC Manufacturing');
    await page.fill('#biz-gstin', '27ABCDE1234F1Z5');
    await page.fill('#biz-cash', '50000');
    await page.click('button:has-text("Create business")');
    await page.waitForURL(/\/b\/\d+$/);
    await page.waitForSelector('h1:has-text("ABC Manufacturing")');
    // Home now shows the summary; with no transactions the cash balance equals the opening balance.
    await page.waitForSelector('text=Current cash balance');
    assert.match(await page.textContent('section'), /Current cash balance₹50,000\.00/);
  });

  await check('create second business (ABC Trading) from the form', async () => {
    await page.goto(`${BASE}/businesses`);
    await page.fill('#biz-name', 'ABC Trading');
    await page.click('button:has-text("Create business")');
    await page.waitForURL(/\/b\/\d+$/);
    await page.waitForSelector('h1:has-text("ABC Trading")');
  });

  await check('business switcher lists both and switching navigates', async () => {
    const options = await page.$$eval('select[aria-label="Active business"] option', (os) => os.map((o) => o.textContent));
    assert.deepEqual(options.sort(), ['ABC Manufacturing', 'ABC Trading']);
    await page.selectOption('select[aria-label="Active business"]', { label: 'ABC Manufacturing' });
    await page.waitForSelector('h1:has-text("ABC Manufacturing")');
  });

  await check('reload keeps the session', async () => {
    await page.reload();
    await page.waitForSelector('h1:has-text("ABC Manufacturing")');
  });

  await check('invalid GSTIN shows a server validation error', async () => {
    await page.goto(`${BASE}/businesses`);
    await page.fill('#biz-name', 'Bad GST');
    await page.fill('#biz-gstin', 'XXXX');
    await page.click('button:has-text("Create business")');
    await page.waitForSelector('[role=alert]:has-text("Validation failed")');
  });

  await check('a second user cannot open the first user\'s business', async () => {
    const ctx = await browser.newContext();
    const p2 = await ctx.newPage();
    const reg = await ctx.request.post(`${API}/auth/register`, {
      data: { email: other, password: 'password123', full_name: 'Other' },
    });
    const token = (await reg.json()).token;
    const bizId = await page.evaluate(() => localStorage.getItem('msme_active_business'));
    const res = await ctx.request.get(`${API}/businesses/${bizId}`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(res.status(), 404);
    // Log the second user into the browser so the app itself performs the request.
    await p2.goto(`${BASE}/login`);
    await p2.evaluate((t) => localStorage.setItem('msme_token', t), token);
    await p2.goto(`${BASE}/b/${bizId}`);
    await p2.waitForSelector('[role=alert]:has-text("Business not found")');
    await ctx.close();
  });

  await check('logout returns to login and blocks the businesses page', async () => {
    await page.click('button:has-text("Log out")');
    await page.waitForURL('**/login');
    await page.goto(`${BASE}/businesses`);
    await page.waitForURL('**/login');
  });

  await check('no uncaught JavaScript errors during the run', async () => {
    assert.deepEqual(errors, []);
  });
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
