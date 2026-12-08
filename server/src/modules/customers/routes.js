const { makeMasterRouter } = require('../common/masterCrud');
const { createSchema, updateSchema } = require('./schemas');

const present = (r) => ({ ...r, id: String(r.id), business_id: String(r.business_id), credit_limit: Number(r.credit_limit) });

module.exports = makeMasterRouter({ table: 'customers', createSchema, updateSchema, present });
