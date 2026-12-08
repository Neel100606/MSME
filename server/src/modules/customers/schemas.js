const { z } = require('zod');
const { GSTIN, money } = require('../common/schemas');

const fields = {
  name: z.string().trim().min(1).max(200),
  phone: z.string().trim().max(30).nullish(),
  email: z.string().trim().toLowerCase().email().max(255).nullish().or(z.literal('')),
  address: z.string().trim().max(1000).nullish(),
  gstin: z.string().trim().toUpperCase().regex(GSTIN, 'Invalid GSTIN format').nullish().or(z.literal('')),
  credit_limit: money.default(0),
};
const createSchema = z.object(fields).transform((d) => ({ ...d, email: d.email || null, gstin: d.gstin || null }));
const updateSchema = z.object(fields).partial().refine((v) => Object.keys(v).length > 0, 'At least one field is required');

module.exports = { createSchema, updateSchema };
