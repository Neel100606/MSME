const express = require('express');
const db = require('../../config/db');
const { validate } = require('../../middleware/validate');
const { notFound, badRequest } = require('../../utils/httpError');
const { positiveMoney, isoDate } = require('../common/schemas');
const { z } = require('zod');

const createSchema = z.object({
  category_id: z.coerce.number().int().positive(),
  amount: positiveMoney,
  expense_date: isoDate,
  vendor: z.string().trim().max(200).nullish(),
  description: z.string().trim().max(1000).nullish(),
});
const updateSchema = createSchema.partial().refine((v) => Object.keys(v).length > 0, 'At least one field is required');

const present = (r) => ({
  id: String(r.id),
  category_id: String(r.category_id),
  category_name: r.category_name,
  amount: Number(r.amount),
  expense_date: r.expense_date,
  vendor: r.vendor,
  description: r.description,
  is_flagged: r.is_flagged,
});

const baseQuery = (businessId) => db('expenses as e')
  .join('expense_categories as c', function join() {
    this.on('c.business_id', 'e.business_id').andOn('c.id', 'e.category_id');
  })
  .where('e.business_id', businessId)
  .select('e.*', 'c.name as category_name');

const router = express.Router({ mergeParams: true });

router.get('/', async (req, res, next) => {
  try {
    const q = baseQuery(req.business.id).orderBy('e.expense_date', 'desc').orderBy('e.id', 'desc');
    if (req.query.from) q.where('e.expense_date', '>=', req.query.from);
    if (req.query.to) q.where('e.expense_date', '<=', req.query.to);
    if (req.query.category_id) q.where('e.category_id', req.query.category_id);
    res.json({ items: (await q).map(present) });
  } catch (err) { next(err); }
});

async function assertCategory(businessId, categoryId) {
  const c = await db('expense_categories').where({ business_id: businessId, id: categoryId }).first();
  if (!c) throw badRequest('Category does not belong to this business');
}

router.post('/', validate(createSchema), async (req, res, next) => {
  try {
    await assertCategory(req.business.id, req.body.category_id);
    const [row] = await db('expenses').insert({ ...req.body, business_id: req.business.id }).returning('*');
    const [item] = await baseQuery(req.business.id).where('e.id', row.id);
    res.status(201).json({ item: present(item) });
  } catch (err) { next(err); }
});

router.patch('/:id', validate(updateSchema), async (req, res, next) => {
  try {
    const exists = await db('expenses').where({ business_id: req.business.id, id: req.params.id }).first();
    if (!exists) throw notFound('Expense not found');
    if (req.body.category_id) await assertCategory(req.business.id, req.body.category_id);
    await db('expenses').where({ id: req.params.id }).update({ ...req.body, updated_at: db.fn.now() });
    const [item] = await baseQuery(req.business.id).where('e.id', req.params.id);
    res.json({ item: present(item) });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const n = await db('expenses').where({ business_id: req.business.id, id: req.params.id }).del();
    if (!n) throw notFound('Expense not found');
    res.status(204).end();
  } catch (err) { next(err); }
});

module.exports = router;
