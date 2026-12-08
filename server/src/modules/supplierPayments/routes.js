const { paymentRouter } = require('../common/docRouter');
const service = require('./service');

module.exports = paymentRouter(service, 'supplier_id');
