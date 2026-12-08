const db = require('../../config/db');
const { round2 } = require('../../utils/money');
const { aging } = require('../aging/service');

/**
 * Each report returns { title, columns: [{key,label,type?}], rows: [{...}], totals?: {...} }.
 * CSV, Excel and PDF are rendered from this same shape, so the three formats always agree.
 */
const REPORTS = {
  'income-expense': {
    title: 'Monthly income and expense summary',
    async build(businessId, { from, to }) {
      const { rows } = await db.raw(`
        WITH months AS (
          SELECT to_char(m, 'YYYY-MM') AS month
          FROM generate_series(COALESCE(?::date, date_trunc('year', now())::date), COALESCE(?::date, now()::date), interval '1 month') m
        )
        SELECT mo.month,
          COALESCE((SELECT SUM(total_amount) FROM sales_invoices WHERE business_id = ? AND status='open' AND to_char(invoice_date,'YYYY-MM') = mo.month), 0) AS revenue,
          COALESCE((SELECT SUM(amount) FROM payments_received WHERE business_id = ? AND to_char(received_date,'YYYY-MM') = mo.month), 0) AS cash_in,
          COALESCE((SELECT SUM(total_amount) FROM purchase_bills WHERE business_id = ? AND status='open' AND to_char(bill_date,'YYYY-MM') = mo.month), 0) AS purchases,
          COALESCE((SELECT SUM(amount) FROM payments_made WHERE business_id = ? AND to_char(paid_date,'YYYY-MM') = mo.month), 0) AS cash_out,
          COALESCE((SELECT SUM(amount) FROM expenses WHERE business_id = ? AND to_char(expense_date,'YYYY-MM') = mo.month), 0) AS expenses
        FROM months mo ORDER BY mo.month
      `, [from || null, to || null, businessId, businessId, businessId, businessId, businessId]);
      const data = rows.map((r) => ({
        month: r.month,
        revenue: round2(r.revenue),
        cash_in: round2(r.cash_in),
        purchases: round2(r.purchases),
        cash_out: round2(r.cash_out),
        expenses: round2(r.expenses),
        accrual_profit: round2(Number(r.revenue) - Number(r.purchases) - Number(r.expenses)),
        net_cash_flow: round2(Number(r.cash_in) - Number(r.cash_out) - Number(r.expenses)),
      }));
      return {
        title: REPORTS['income-expense'].title,
        columns: [
          { key: 'month', label: 'Month' },
          { key: 'revenue', label: 'Sales (revenue)', type: 'money' },
          { key: 'cash_in', label: 'Cash received', type: 'money' },
          { key: 'purchases', label: 'Purchases', type: 'money' },
          { key: 'cash_out', label: 'Paid to suppliers', type: 'money' },
          { key: 'expenses', label: 'Expenses', type: 'money' },
          { key: 'accrual_profit', label: 'Accrual profit', type: 'money' },
          { key: 'net_cash_flow', label: 'Net cash flow', type: 'money' },
        ],
        rows: data,
        totals: sumKeys(data, ['revenue', 'cash_in', 'purchases', 'cash_out', 'expenses', 'accrual_profit', 'net_cash_flow']),
      };
    },
  },

  'customer-outstanding': {
    title: 'Customer outstanding balances',
    async build(businessId, { asOf }) {
      const { parties, total } = await aging(businessId, { type: 'receivable', asOf });
      return {
        title: REPORTS['customer-outstanding'].title,
        subtitle: `As of ${asOf}`,
        columns: [
          { key: 'party_name', label: 'Customer' },
          { key: 'not_due', label: 'Not due', type: 'money' },
          { key: '0_30', label: '0–30 days', type: 'money' },
          { key: '31_60', label: '31–60 days', type: 'money' },
          { key: '61_90', label: '61–90 days', type: 'money' },
          { key: '90_plus', label: '90+ days', type: 'money' },
          { key: 'total', label: 'Total', type: 'money' },
        ],
        rows: parties.map((p) => ({ party_name: p.party_name, ...p.buckets, total: p.total })),
        totals: { total },
      };
    },
  },

  'supplier-payables': {
    title: 'Supplier payables',
    async build(businessId, { asOf }) {
      const { parties, total } = await aging(businessId, { type: 'payable', asOf });
      return {
        title: REPORTS['supplier-payables'].title,
        subtitle: `As of ${asOf}`,
        columns: [
          { key: 'party_name', label: 'Supplier' },
          { key: 'not_due', label: 'Not due', type: 'money' },
          { key: '0_30', label: '0–30 days', type: 'money' },
          { key: '31_60', label: '31–60 days', type: 'money' },
          { key: '61_90', label: '61–90 days', type: 'money' },
          { key: '90_plus', label: '90+ days', type: 'money' },
          { key: 'total', label: 'Total', type: 'money' },
        ],
        rows: parties.map((p) => ({ party_name: p.party_name, ...p.buckets, total: p.total })),
        totals: { total },
      };
    },
  },

  'expense-breakdown': {
    title: 'Expense breakdown by category',
    async build(businessId, { from, to }) {
      const q = db('expenses as e')
        .join('expense_categories as c', function join() { this.on('c.business_id', 'e.business_id').andOn('c.id', 'e.category_id'); })
        .where('e.business_id', businessId)
        .groupBy('c.name')
        .select('c.name as category')
        .sum('e.amount as amount')
        .count('e.id as count')
        .orderBy('amount', 'desc');
      if (from) q.where('e.expense_date', '>=', from);
      if (to) q.where('e.expense_date', '<=', to);
      const data = (await q).map((r) => ({ category: r.category, count: Number(r.count), amount: round2(r.amount) }));
      return {
        title: REPORTS['expense-breakdown'].title,
        columns: [
          { key: 'category', label: 'Category' },
          { key: 'count', label: 'Entries', type: 'number' },
          { key: 'amount', label: 'Amount', type: 'money' },
        ],
        rows: data,
        totals: sumKeys(data, ['amount']),
      };
    },
  },
};

function sumKeys(rows, keys) {
  const out = {};
  for (const k of keys) out[k] = round2(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0));
  return out;
}

module.exports = { REPORTS };
