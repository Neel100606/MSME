const db = require('../../config/db');
const { round2 } = require('../../utils/money');

const num = (v) => round2(Number(v) || 0);

/**
 * Financial summary. Revenue, cash, and profit are reported as separate figures:
 *  - Revenue = invoices issued in the period (accrual).
 *  - Cash received = customer payments received in the period.
 * They are never merged into one number.
 */
async function summary(businessId, { from, to }) {
  const range = (q, col) => {
    if (from) q.where(col, '>=', from);
    if (to) q.where(col, '<=', to);
    return q;
  };

  const [biz] = await db('businesses').where({ id: businessId }).select('opening_cash_balance');
  const [revenue] = await range(db('sales_invoices').where({ business_id: businessId, status: 'open' }).sum('total_amount as v'), 'invoice_date');
  const [purchases] = await range(db('purchase_bills').where({ business_id: businessId, status: 'open' }).sum('total_amount as v'), 'bill_date');
  const [cashIn] = await range(db('payments_received').where({ business_id: businessId }).sum('amount as v'), 'received_date');
  const [cashOut] = await range(db('payments_made').where({ business_id: businessId }).sum('amount as v'), 'paid_date');
  const [expenses] = await range(db('expenses').where({ business_id: businessId }).sum('amount as v'), 'expense_date');

  // Balances are point-in-time and ignore the period filter.
  const [{ receivable }] = await db.raw(`
    SELECT COALESCE((SELECT SUM(total_amount) FROM sales_invoices WHERE business_id = ? AND status = 'open'), 0)
         - COALESCE((SELECT SUM(a.amount) FROM payment_allocations a
                      JOIN sales_invoices i ON i.business_id = a.business_id AND i.id = a.invoice_id
                      WHERE a.business_id = ? AND i.status = 'open'), 0) AS receivable
  `, [businessId, businessId]).then((r) => r.rows);

  const [{ payable }] = await db.raw(`
    SELECT COALESCE((SELECT SUM(total_amount) FROM purchase_bills WHERE business_id = ? AND status = 'open'), 0)
         - COALESCE((SELECT SUM(a.amount) FROM bill_allocations a
                      JOIN purchase_bills b ON b.business_id = a.business_id AND b.id = a.bill_id
                      WHERE a.business_id = ? AND b.status = 'open'), 0) AS payable
  `, [businessId, businessId]).then((r) => r.rows);

  const [{ all_cash_in }] = await db('payments_received').where({ business_id: businessId }).sum('amount as all_cash_in');
  const [{ all_cash_out }] = await db('payments_made').where({ business_id: businessId }).sum('amount as all_cash_out');
  const [{ all_expenses }] = await db('expenses').where({ business_id: businessId }).sum('amount as all_expenses');

  return {
    period: { from: from || null, to: to || null },
    revenue: {
      sales_invoiced: num(revenue.v),
      purchases_billed: num(purchases.v),
      expenses: num(expenses.v),
      // Accrual view: before inventory adjustments, which the MVP does not track.
      accrual_profit: num(Number(revenue.v) - Number(purchases.v) - Number(expenses.v)),
    },
    cash: {
      cash_received: num(cashIn.v),
      cash_paid_to_suppliers: num(cashOut.v),
      expenses_paid: num(expenses.v),
      net_cash_flow: num(Number(cashIn.v) - Number(cashOut.v) - Number(expenses.v)),
      // Balance as of today, all-time.
      current_cash_balance: num(
        Number(biz.opening_cash_balance) + Number(all_cash_in) - Number(all_cash_out) - Number(all_expenses),
      ),
    },
    balances: {
      receivables_outstanding: num(receivable),
      payables_outstanding: num(payable),
    },
  };
}

module.exports = { summary };
