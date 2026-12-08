const express = require('express');
const db = require('../../config/db');
const { notFound } = require('../../utils/httpError');
const { validate } = require('../../middleware/validate');

/**
 * List/create/get/update/delete routes for a business-scoped master table.
 * Every query is restricted to req.business.id.
 */
function makeMasterRouter({ table, createSchema, updateSchema, present = (r) => r, orderBy = 'name' }) {
  const router = express.Router({ mergeParams: true });

  const load = async (businessId, id) => {
    const row = await db(table).where({ business_id: businessId, id }).first();
    if (!row) throw notFound('Record not found');
    return row;
  };

  router.get('/', async (req, res, next) => {
    try {
      const q = db(table).where({ business_id: req.business.id }).orderBy(orderBy);
      if (req.query.search) q.whereILike(orderBy, `%${req.query.search}%`);
      const rows = await q;
      res.json({ items: rows.map(present) });
    } catch (err) { next(err); }
  });

  router.post('/', validate(createSchema), async (req, res, next) => {
    try {
      const [row] = await db(table).insert({ ...req.body, business_id: req.business.id }).returning('*');
      res.status(201).json({ item: present(row) });
    } catch (err) { next(err); }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      res.json({ item: present(await load(req.business.id, req.params.id)) });
    } catch (err) { next(err); }
  });

  router.patch('/:id', validate(updateSchema), async (req, res, next) => {
    try {
      await load(req.business.id, req.params.id);
      const [row] = await db(table)
        .where({ business_id: req.business.id, id: req.params.id })
        .update({ ...req.body, updated_at: db.fn.now() })
        .returning('*');
      res.json({ item: present(row) });
    } catch (err) { next(err); }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      await load(req.business.id, req.params.id);
      await db(table).where({ business_id: req.business.id, id: req.params.id }).del();
      res.status(204).end();
    } catch (err) { next(err); }
  });

  return router;
}

module.exports = { makeMasterRouter };
