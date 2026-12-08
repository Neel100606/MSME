const db = require('../../config/db');
const { round2 } = require('../../utils/money');

/**
 * Builds each model's input from ONE business's ledger. Every query is filtered by business_id,
 * so the model only ever sees the caller's data.
 */

const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const today = () => new Date().toISOString().slice(0, 10);

/** Current balance as of today, from the ledger (cash only, no sales assumed). */
async function currentBalance(businessId) {
  const [biz] = await db('businesses').where({ id: businessId }).select('opening_cash_balance');
  const [{ cin }] = await db('payments_received').where({ business_id: businessId }).sum('amount as cin');
  const [{ cout }] = await db('payments_made').where({ business_id: businessId }).sum('amount as cout');
  const [{ exp }] = await db('expenses').where({ business_id: businessId }).sum('amount as exp');
  return round2(Number(biz.opening_cash_balance) + Number(cin) - Number(cout) - Number(exp));
}

/**
 * Per-customer payment behaviour, from invoices that have been fully settled.
 * days_late = last receipt date - due date (negative means early).
 */
async function customerPaymentStats(businessId) {
  const rows = await db.raw(`
    SELECT i.customer_id, i.due_date, i.total_amount,
           MAX(pr.received_date) AS last_paid,
           COALESCE((SELECT SUM(a.amount) FROM payment_allocations a
                     WHERE a.business_id = i.business_id AND a.invoice_id = i.id), 0) AS settled
    FROM sales_invoices i
    LEFT JOIN payment_allocations a ON a.business_id = i.business_id AND a.invoice_id = i.id
    LEFT JOIN payments_received pr ON pr.business_id = a.business_id AND pr.id = a.payment_id
    WHERE i.business_id = ? AND i.status = 'open'
    GROUP BY i.id, i.customer_id, i.due_date, i.total_amount, i.business_id
  `, [businessId]);
  const byCustomer = new Map();
  for (const r of rows.rows) {
    const key = String(r.customer_id);
    if (!byCustomer.has(key)) byCustomer.set(key, { paid: [], open: [] });
    const bucket = byCustomer.get(key);
    if (Number(r.settled) >= Number(r.total_amount) && r.last_paid) {
      bucket.paid.push({ days_late: (new Date(iso(r.last_paid)) - new Date(iso(r.due_date))) / 86400000 });
    }
  }
  return byCustomer;
}

async function openReceivables(businessId) {
  return db.raw(`
    SELECT i.id, i.customer_id, p.name AS customer_name, i.invoice_number, i.due_date, i.total_amount,
           (i.total_amount - COALESCE(s.settled, 0)) AS outstanding
    FROM sales_invoices i
    JOIN customers p ON p.business_id = i.business_id AND p.id = i.customer_id
    LEFT JOIN (SELECT invoice_id, SUM(amount) AS settled FROM payment_allocations
               WHERE business_id = ? GROUP BY invoice_id) s ON s.invoice_id = i.id
    WHERE i.business_id = ? AND i.status = 'open' AND (i.total_amount - COALESCE(s.settled, 0)) > 0
  `, [businessId, businessId]).then((r) => r.rows);
}

async function openBills(businessId) {
  return db.raw(`
    SELECT b.id, b.bill_number, b.due_date, b.total_amount,
           (b.total_amount - COALESCE(s.settled, 0)) AS outstanding
    FROM purchase_bills b
    LEFT JOIN (SELECT bill_id, SUM(amount) AS settled FROM bill_allocations
               WHERE business_id = ? GROUP BY bill_id) s ON s.bill_id = b.id
    WHERE b.business_id = ? AND b.status = 'open' AND (b.total_amount - COALESCE(s.settled, 0)) > 0
  `, [businessId, businessId]).then((r) => r.rows);
}

/** Daily cash-in totals over a window, with zero-filled days, for the run-rate mean and spread. */
async function dailySalesCash(businessId, days) {
  const rows = await db.raw(`
    SELECT received_date::text AS d, SUM(amount) AS v FROM payments_received
    WHERE business_id = ? AND received_date >= (CURRENT_DATE - ?::int) GROUP BY received_date
  `, [businessId, days]).then((r) => r.rows);
  const map = new Map(rows.map((r) => [r.d, Number(r.v)]));
  const series = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    series.push(map.get(d) || 0);
  }
  const mean = series.reduce((s, v) => s + v, 0) / series.length;
  const variance = series.reduce((s, v) => s + (v - mean) ** 2, 0) / series.length;
  return { mean, stdev: Math.sqrt(variance), historyDays: rows.length ? days : 0 };
}

async function dailyExpenseRunRate(businessId, days) {
  const [{ v }] = await db('expenses').where({ business_id: businessId })
    .whereRaw(`expense_date >= CURRENT_DATE - ?::int`, [days]).sum('amount as v');
  return Number(v) / days;
}

async function customerFeatures(businessId) {
  const stats = await customerPaymentStats(businessId);
  const customers = await db('customers').where({ business_id: businessId }).select('id', 'name');
  const openInv = await openReceivables(businessId);
  const todayStr = today();
  return customers.map((c) => {
    const key = String(c.id);
    const paid = stats.get(key)?.paid || [];
    const mine = openInv.filter((i) => String(i.customer_id) === key);
    const overdue = mine.filter((i) => iso(i.due_date) < todayStr);
    const avgLate = paid.length ? paid.reduce((s, p) => s + p.days_late, 0) / paid.length : null;
    const outstanding = mine.reduce((s, i) => s + Number(i.outstanding), 0);
    return {
      customer_id: key,
      name: c.name,
      paid_invoice_count: paid.length,
      avg_days_late: avgLate === null ? null : round2(avgLate),
      late_payment_count: paid.filter((p) => p.days_late > 0).length,
      overdue_invoice_count: overdue.length,
      overdue_amount: round2(overdue.reduce((s, i) => s + Number(i.outstanding), 0)),
      outstanding_amount: round2(outstanding),
      avg_invoice_amount: mine.length ? round2(mine.reduce((s, i) => s + Number(i.total_amount), 0) / mine.length) : 0,
    };
  });
}

module.exports = {
  currentBalance, customerPaymentStats, openReceivables, openBills,
  dailySalesCash, dailyExpenseRunRate, customerFeatures, iso, today,
};
