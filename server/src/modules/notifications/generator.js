const db = require('../../config/db');
const mlService = require('../ml/service');
const inputs = require('../ml/inputs');
const { round2 } = require('../../utils/money');

const money = (n) => `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const addDays = (d, n) => new Date(new Date(d + 'T00:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10);

/**
 * Builds the alerts for one business. Every row has a dedupe_key, so running this
 * repeatedly never creates duplicates. Each alert is about a real ledger record or model output.
 */
async function generate(businessId, { now = new Date() } = {}) {
  const today = now.toISOString().slice(0, 10);
  const soon = addDays(today, 3);
  const created = [];

  const add = async (n) => {
    const [row] = await db('notifications')
      .insert({ business_id: businessId, ...n })
      .onConflict(['business_id', 'dedupe_key'])
      .ignore()
      .returning('id');
    if (row) created.push(n.type);
  };

  const receivables = await inputs.openReceivables(businessId);
  for (const r of receivables) {
    const due = inputs.iso(r.due_date);
    if (due < today) {
      await add({
        type: 'invoice_overdue', title: `Overdue: ${r.invoice_number}`,
        message: `${r.customer_name} owes ${money(r.outstanding)}, due ${due}.`,
        dedupe_key: `overdue:${r.id}`,
      });
    } else if (due <= soon) {
      await add({
        type: 'invoice_due_soon', title: `Due soon: ${r.invoice_number}`,
        message: `${r.customer_name} owes ${money(r.outstanding)}, due ${due}.`,
        dedupe_key: `due:${r.id}:${due}`,
      });
    }
  }

  const bills = await inputs.openBills(businessId);
  for (const b of bills) {
    const due = inputs.iso(b.due_date);
    if (due >= today && due <= soon) {
      await add({
        type: 'bill_due_soon', title: `Supplier bill due: ${b.bill_number}`,
        message: `${money(b.outstanding)} due ${due}.`,
        dedupe_key: `bill:${b.id}:${due}`,
      });
    }
  }

  const flagged = await db('expenses').where({ business_id: businessId, is_flagged: true })
    .select('id', 'amount', 'vendor', 'expense_date');
  for (const e of flagged) {
    await add({
      type: 'unusual_expense', title: 'Unusual expense for review',
      message: `${money(e.amount)}${e.vendor ? ` (${e.vendor})` : ''} on ${inputs.iso(e.expense_date)} stood out from its category. Check it when you can.`,
      dedupe_key: `expense:${e.id}`,
    });
  }

  // Shortage: uses the same committed forecast as the Insights page. Skipped if the model is down.
  try {
    const fc = await mlService.cashForecast(businessId, 30);
    if (fc.shortage) {
      await add({
        type: 'cash_shortage', title: 'Predicted cash shortage',
        message: `Committed cash may fall to ${money(fc.shortage.projected_balance)} on ${fc.shortage.first_day} (predicted). ${fc.shortage.suggested_actions[0] || ''}`.trim(),
        dedupe_key: `shortage:${fc.shortage.first_day}`,
      });
    }
  } catch {
    // The AI service being down must not stop other alerts.
  }

  if (now.getUTCDate() === 1) {
    const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const monthKey = prev.toISOString().slice(0, 7);
    const [{ revenue }] = await db('sales_invoices').where({ business_id: businessId, status: 'open' })
      .whereRaw(`to_char(invoice_date, 'YYYY-MM') = ?`, [monthKey]).sum('total_amount as revenue');
    const [{ cash }] = await db('payments_received').where({ business_id: businessId })
      .whereRaw(`to_char(received_date, 'YYYY-MM') = ?`, [monthKey]).sum('amount as cash');
    await add({
      type: 'monthly_summary', title: `Summary ready: ${monthKey}`,
      message: `Sales invoiced ${money(revenue)}; cash received ${money(cash)}. Both are actual figures.`,
      dedupe_key: `summary:${monthKey}`,
    });
  }

  return { created: created.length };
}

async function generateAll() {
  const businesses = await db('businesses').select('id');
  let total = 0;
  for (const b of businesses) {
    try {
      total += (await generate(b.id)).created;
    } catch (err) {
      console.error(`notification generation failed for business ${b.id}`, err.message);
    }
  }
  return total;
}

module.exports = { generate, generateAll, round2 };
