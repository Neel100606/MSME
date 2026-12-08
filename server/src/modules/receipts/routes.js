const { paymentRouter } = require('../common/docRouter');
const service = require('./service');

module.exports = paymentRouter(service, 'customer_id');
