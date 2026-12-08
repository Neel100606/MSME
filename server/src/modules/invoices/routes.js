const { documentRouter } = require('../common/docRouter');
const service = require('./service');

module.exports = documentRouter(service, 'customer_id');
