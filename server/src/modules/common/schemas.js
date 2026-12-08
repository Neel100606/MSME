const { z } = require('zod');

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const money = z.coerce.number().finite().nonnegative().max(1e12);
const positiveMoney = z.coerce.number().finite().positive().max(1e12);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

module.exports = { GSTIN, money, positiveMoney, isoDate };
