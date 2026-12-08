const { makeMasterRouter } = require('../common/masterCrud');
const { createSchema, updateSchema } = require('./schemas');

const present = (r) => ({ ...r, id: String(r.id), business_id: String(r.business_id) });

module.exports = makeMasterRouter({ table: 'expense_categories', createSchema, updateSchema, present });
