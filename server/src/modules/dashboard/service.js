const db = require('../../config/db');
const { round2 } = require('../../utils/money');
const { aging } = require('../aging/service');

/**
 * Month-by-month series. Revenue and cash are separate columns, as in the summary.
 * Months are YYYY-MM strings in the database's date space.
 */
async function monthly(businessId, months) {
  const from = new Date();
  from.setUTCDate(1);
  from.setUTCMonth(from.getUTCMonth() - (months - 1));
  const start = from.toISOString().slice(0, 7) + '-01';

  const series = new Map();
  const slot = (m) => {
    if (!series.has(m)) series.set(m, { month: m, revenue: 0, cash_in: 0, purchases: 0, cash_out: 0, expenses: 0 });
    return series.get(m);
  };
  for (let i = 0; i < months; i++) {
    const d = new Date(from);
    d.setUTCMonth(from.getUTCMonth() + i);
    slot(d.toISOString().slice(0, 7));
  }

  const add = async (sql, key, bind) => {
    const { rows } = await db.raw(sql, bind);
    for (const r of rows) slot(r.m)[key] = round2(r.v);
  };
  await add(`SELECT to_char(invoice_date,'YYYY-MM') AS m, SUM(total_amount) AS v FROM sales_invoices
             WHERE business_id = ? AND status = 'open' AND invoice_date >= ? GROUP BY 1`, 'revenue', [businessId, start]);
  await add(`SELECT to_char(received_date,'YYYY-MM') AS m, SUM(amount) AS v FROM payments_received
             WHERE business_id = ? AND received_date >= ? GROUP BY 1`, 'cash_in', [businessId, start]);
  await add(`SELECT to_char(bill_date,'YYYY-MM') AS m, SUM(total_amount) AS v FROM purchase_bills
             WHERE business_id = ? AND status = 'open' AND bill_date >= ? GROUP BY 1`, 'purchases', [businessId, start]);
  await add(`SELECT to_char(paid_date,'YYYY-MM') AS m, SUM(amount) AS v FROM payments_made
             WHERE business_id = ? AND paid_date >= ? GROUP BY 1`, 'cash_out', [businessId, start]);
  await add(`SELECT to_char(expense_date,'YYYY-MM') AS m, SUM(amount) AS v FROM expenses
             WHERE business_id = ? AND expense_date >= ? GROUP BY 1`, 'expenses', [businessId, start]);

  return [...series.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** Most overdue receivables, for the dashboard's live panel. */
async function overdue(businessId, limit = 5) {
  const today = new Date().toISOString().slice(0, 10);
  const { documents } = await aging(businessId, { type: 'receivable', asOf: today });
  return documents
    .filter((d) => d.days_overdue > 0)
    .slice(0, limit)
    .map((d) => ({ ...d, party_id: d.party_id, outstanding: d.outstanding }));
}

module.exports = { monthly, overdue };
