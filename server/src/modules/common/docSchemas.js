const { z } = require('zod');
const { positiveMoney, money, isoDate } = require('./schemas');

const lineSchema = z.object({
  material_id: z.coerce.number().int().positive().nullish(),
  description: z.string().trim().min(1).max(300),
  qty: positiveMoney,
  rate: money,
});

/** Builds the create schema for a document whose party field is `partyField`. */
function documentCreateSchema(partyField) {
  return z.object({
    [partyField]: z.coerce.number().int().positive(),
    issue_date: isoDate,
    due_date: isoDate,
    notes: z.string().trim().max(1000).nullish(),
    lines: z.array(lineSchema).min(1, 'At least one line item is required').max(200),
  }).refine((d) => d.due_date >= d.issue_date, { message: 'Due date cannot be before the issue date', path: ['due_date'] });
}

const allocationSchema = z.object({
  doc_id: z.coerce.number().int().positive(),
  amount: positiveMoney,
});

/** Builds the payment schema (receipt or supplier payment). */
function paymentCreateSchema(partyField) {
  return z.object({
    [partyField]: z.coerce.number().int().positive(),
    amount: positiveMoney,
    date: isoDate,
    method: z.enum(['cash', 'bank_transfer', 'upi', 'cheque', 'card', 'other']).default('bank_transfer'),
    reference: z.string().trim().max(100).nullish(),
    allocations: z.array(allocationSchema).max(100).optional(),
  }).refine((d) => {
    const total = (d.allocations || []).reduce((s, a) => s + a.amount, 0);
    return Math.round(total * 100) <= Math.round(d.amount * 100);
  }, { message: 'Allocations cannot exceed the payment amount', path: ['allocations'] });
}

const allocateSchema = z.object({
  allocations: z.array(allocationSchema).min(1).max(100),
});

module.exports = { documentCreateSchema, paymentCreateSchema, allocateSchema };
