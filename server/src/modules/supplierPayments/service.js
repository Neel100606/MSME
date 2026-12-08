const { buildPaymentService } = require('../common/payments');

module.exports = buildPaymentService({
  label: 'Supplier payment',
  partyWord: 'supplier',
  payment: 'payments_made',
  alloc: 'bill_allocations',
  party: 'supplier_id',
  partyTable: 'suppliers',
  doc: 'purchase_bills',
  dateCol: 'paid_date',
  dateValue: (r) => r.paid_date,
  allocPaymentCol: 'payment_id',
  allocDocCol: 'bill_id',
  docNumberCol: 'bill_number',
});
