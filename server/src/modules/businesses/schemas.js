const { z } = require('zod');

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const money = z.coerce.number().finite().min(-1e12).max(1e12);

const businessFields = {
  name: z.string().trim().min(1).max(200),
  gstin: z.string().trim().toUpperCase().regex(GSTIN, 'Invalid GSTIN format').nullish(),
  address: z.string().trim().max(1000).nullish(),
  business_type: z.string().trim().max(100).nullish(),
  opening_cash_balance: money.default(0),
};

const createBusinessSchema = z.object(businessFields);
const updateBusinessSchema = z.object(businessFields).partial().refine(
  (v) => Object.keys(v).length > 0,
  'At least one field is required',
);

module.exports = { createBusinessSchema, updateBusinessSchema };
