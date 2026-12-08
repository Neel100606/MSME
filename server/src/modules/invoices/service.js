const { buildDocumentService } = require('../common/documents');

module.exports = buildDocumentService({
  label: 'Invoice',
  partyLabel: 'Customer',
  doc: 'sales_invoices',
  lines: 'sales_invoice_lines',
  lineParent: 'invoice_id',
  party: 'customer_id',
  partyTable: 'customers',
  numberCol: 'invoice_number',
  prefix: 'INV',
  issueDateCol: 'invoice_date',
  allocTable: 'payment_allocations',
  allocDocCol: 'invoice_id',
});
