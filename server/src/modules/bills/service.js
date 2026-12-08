const { buildDocumentService } = require('../common/documents');

module.exports = buildDocumentService({
  label: 'Bill',
  partyLabel: 'Supplier',
  doc: 'purchase_bills',
  lines: 'purchase_bill_lines',
  lineParent: 'bill_id',
  party: 'supplier_id',
  partyTable: 'suppliers',
  numberCol: 'bill_number',
  prefix: 'BILL',
  issueDateCol: 'bill_date',
  allocTable: 'bill_allocations',
  allocDocCol: 'bill_id',
});
