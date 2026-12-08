const db = require('../../config/db');
const ai = require('../../clients/aiServiceClient');
const inputs = require('./inputs');
const { round2 } = require('../../utils/money');

const LOOKBACK = 90;

/** Cash forecast. Expected receipts are shifted by each customer's own payment history. */
async function cashForecast(businessId, horizonDays) {
  const asOf = inputs.today();
  const [opening, receivables, bills, sales, expenseRate, stats] = await Promise.all([
    inputs.currentBalance(businessId),
    inputs.openReceivables(businessId),
    inputs.openBills(businessId),
    inputs.dailySalesCash(businessId, LOOKBACK),
    inputs.dailyExpenseRunRate(businessId, LOOKBACK),
    inputs.customerPaymentStats(businessId),
  ]);

  const addDays = (d, n) => new Date(new Date(d + 'T00:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10);
  const later = (a, b) => (a > b ? a : b);

  const expectedCollections = receivables.map((r) => {
    const history = stats.get(String(r.customer_id))?.paid || [];
    const avgLate = history.length ? Math.max(0, history.reduce((s, p) => s + p.days_late, 0) / history.length) : 0;
    // Pay date = due date + the customer's typical lateness, never before today.
    const predicted = addDays(inputs.iso(r.due_date), Math.round(avgLate));
    return { id: String(r.id), day: later(predicted, asOf), amount: round2(r.outstanding), label: `${r.customer_name} · ${r.invoice_number}` };
  });
  const scheduledPayments = bills.map((b) => ({
    id: String(b.id),
    day: later(inputs.iso(b.due_date), asOf),
    amount: round2(b.outstanding),
    label: b.bill_number,
  }));

  const result = await ai.post('/forecast', {
    opening_balance: opening,
    as_of: asOf,
    horizon_days: horizonDays,
    expected_collections: expectedCollections,
    scheduled_payments: scheduledPayments,
    daily_expense_run_rate: round2(expenseRate),
    daily_sales_run_rate: round2(sales.mean),
    daily_sales_stdev: round2(sales.stdev),
    history_days: sales.historyDays,
  });

  return {
    ...result,
    as_of: asOf,
    opening_balance: opening,
    // Shown so the owner can see exactly what the forecast was built from.
    basis: {
      expected_collections: expectedCollections.length,
      expected_collections_total: round2(expectedCollections.reduce((s, c) => s + c.amount, 0)),
      scheduled_payments: scheduledPayments.length,
      scheduled_payments_total: round2(scheduledPayments.reduce((s, c) => s + c.amount, 0)),
      daily_expense_run_rate: round2(expenseRate),
      daily_sales_run_rate: round2(sales.mean),
    },
  };
}

async function customerRisk(businessId) {
  const features = await inputs.customerFeatures(businessId);
  if (features.length === 0) return { items: [] };
  return ai.post('/delay-risk', { customers: features });
}

/** Runs anomaly detection on the last year and stores the result on the expense rows. */
async function expenseAnomalies(businessId) {
  const since = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  const rows = await db('expenses as e')
    .join('expense_categories as c', function join() { this.on('c.business_id', 'e.business_id').andOn('c.id', 'e.category_id'); })
    .where('e.business_id', businessId)
    .where('e.expense_date', '>=', since)
    .select('e.id', 'c.name as category', 'e.amount', 'e.expense_date', 'e.vendor');

  const result = await ai.post('/anomalies', {
    today: inputs.today(),
    expenses: rows.map((r) => ({
      id: String(r.id), category: r.category, amount: Number(r.amount),
      day: inputs.iso(r.expense_date), vendor: r.vendor || null,
    })),
  });

  // Persist the flags so the expense list can show them. Only this business's rows are touched.
  const flagged = result.flags.map((f) => Number(f.expense_id));
  await db.transaction(async (trx) => {
    await trx('expenses').where({ business_id: businessId }).where('expense_date', '>=', since).update({ is_flagged: false });
    if (flagged.length) {
      await trx('expenses').where({ business_id: businessId }).whereIn('id', flagged).update({ is_flagged: true });
    }
  });
  return result;
}

module.exports = { cashForecast, customerRisk, expenseAnomalies };
