const express = require('express');
const { requireBusinessAccess } = require('../../middleware/businessScope');

const customers = require('../customers/routes');
const suppliers = require('../suppliers/routes');
const materials = require('../materials/routes');
const expenseCategories = require('../expenseCategories/routes');
const invoices = require('../invoices/routes');
const bills = require('../bills/routes');
const receipts = require('../receipts/routes');
const supplierPayments = require('../supplierPayments/routes');
const expenses = require('../expenses/routes');
const summary = require('../summary/routes');
const aging = require('../aging/routes');
const documents = require('../documents/routes');
const dashboard = require('../dashboard/routes');
const reports = require('../reports/routes');
const ml = require('../ml/routes');
const copilot = require('../copilot/routes');
const notifications = require('../notifications/routes');

/**
 * Everything under /api/businesses/:businessId/... is business-scoped.
 * requireBusinessAccess runs first, so a route can't be reached for a business the user doesn't own.
 */
const router = express.Router({ mergeParams: true });
router.use(requireBusinessAccess);
router.use('/customers', customers);
router.use('/suppliers', suppliers);
router.use('/materials', materials);
router.use('/expense-categories', expenseCategories);
router.use('/invoices', invoices);
router.use('/bills', bills);
router.use('/receipts', receipts);
router.use('/supplier-payments', supplierPayments);
router.use('/expenses', expenses);
router.use('/summary', summary);
router.use('/aging', aging);
router.use('/documents', documents);
router.use('/dashboard', dashboard);
router.use('/reports', reports);
router.use('/ml', ml);
router.use('/copilot', copilot);
router.use('/notifications', notifications);

module.exports = router;
