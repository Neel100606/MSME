const { buildPaymentService } = require('../common/payments');

module.exports = buildPaymentService({
  label: 'Receipt',
  partyWord: 'customer',
  payment: 'payments_received',
  alloc: 'payment_allocations',
  party: 'customer_id',
  partyTable: 'customers',
  doc: 'sales_invoices',
  dateCol: 'received_date',
  dateValue: (r) => r.received_date,
  allocPaymentCol: 'payment_id',
  allocDocCol: 'invoice_id',
  docNumberCol: 'invoice_number',
});
