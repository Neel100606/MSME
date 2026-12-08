const db = require('../../config/db');
const { round2 } = require('../../utils/money');

const BUCKETS = ['not_due', '0_30', '31_60', '61_90', '90_plus'];

/** Days past due -> bucket. Due today counts as 0 days overdue. */
function bucketFor(daysOverdue) {
  if (daysOverdue < 0) return 'not_due';
  if (daysOverdue <= 30) return '0_30';
  if (daysOverdue <= 60) return '31_60';
  if (daysOverdue <= 90) return '61_90';
  return '90_plus';
}

/**
 * Open documents with their outstanding balance, as of a given date.
 * Voided documents are excluded. Allocations are subtracted per document.
 */
const CONFIG = {
  receivable: {
    doc: 'sales_invoices', alloc: 'payment_allocations', allocDocCol: 'invoice_id',
    party: 'customer_id', partyTable: 'customers', numberCol: 'invoice_number', dateCol: 'invoice_date',
  },
  payable: {
    doc: 'purchase_bills', alloc: 'bill_allocations', allocDocCol: 'bill_id',
    party: 'supplier_id', partyTable: 'suppliers', numberCol: 'bill_number', dateCol: 'bill_date',
  },
};

async function openDocuments(businessId, type, asOf) {
  const c = CONFIG[type];
  const rows = await db.raw(`
    SELECT d.id, d.${c.party} AS party_id, p.name AS party_name, d.${c.numberCol} AS number,
           d.${c.dateCol} AS issue_date, d.due_date, d.total_amount,
           COALESCE(s.settled, 0) AS settled,
           (d.total_amount - COALESCE(s.settled, 0)) AS outstanding,
           (?::date - d.due_date) AS days_overdue
    FROM ${c.doc} d
    JOIN ${c.partyTable} p ON p.business_id = d.business_id AND p.id = d.${c.party}
    LEFT JOIN (
      SELECT ${c.allocDocCol} AS doc_id, SUM(amount) AS settled
      FROM ${c.alloc} WHERE business_id = ? GROUP BY ${c.allocDocCol}
    ) s ON s.doc_id = d.id
    WHERE d.business_id = ? AND d.status = 'open'
      AND d.total_amount - COALESCE(s.settled, 0) > 0
    ORDER BY days_overdue DESC, d.id
  `, [asOf, businessId, businessId]);
  return rows.rows.map((r) => ({
    id: String(r.id),
    party_id: String(r.party_id),
    party_name: r.party_name,
    number: r.number,
    issue_date: r.issue_date,
    due_date: r.due_date,
    outstanding: round2(r.outstanding),
    days_overdue: Number(r.days_overdue),
    bucket: bucketFor(Number(r.days_overdue)),
  }));
}

async function aging(businessId, { type, asOf }) {
  const docs = await openDocuments(businessId, type, asOf);

  const totals = Object.fromEntries(BUCKETS.map((b) => [b, 0]));
  for (const d of docs) totals[d.bucket] = round2(totals[d.bucket] + d.outstanding);
  const grandTotal = round2(Object.values(totals).reduce((s, v) => s + v, 0));

  // Per-party breakdown, so the owner can see who to chase first.
  const byParty = new Map();
  for (const d of docs) {
    if (!byParty.has(d.party_id)) {
      byParty.set(d.party_id, {
        party_id: d.party_id, party_name: d.party_name,
        total: 0, oldest_days_overdue: d.days_overdue,
        buckets: Object.fromEntries(BUCKETS.map((b) => [b, 0])),
      });
    }
    const p = byParty.get(d.party_id);
    p.total = round2(p.total + d.outstanding);
    p.buckets[d.bucket] = round2(p.buckets[d.bucket] + d.outstanding);
    p.oldest_days_overdue = Math.max(p.oldest_days_overdue, d.days_overdue);
  }
  const parties = [...byParty.values()].sort((a, b) => b.total - a.total);

  return {
    type,
    as_of: asOf,
    buckets: totals,
    total: grandTotal,
    parties,
    documents: docs,
  };
}

module.exports = { aging, bucketFor, BUCKETS };
