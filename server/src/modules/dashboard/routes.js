const express = require('express');
const { z } = require('zod');
const { validate } = require('../../middleware/validate');
const { monthly, overdue } = require('./service');

const router = express.Router({ mergeParams: true });

router.get('/monthly', validate(z.object({ months: z.coerce.number().int().min(1).max(36).default(12) }), 'query'), async (req, res, next) => {
  try {
    res.json({ items: await monthly(req.business.id, req.query.months) });
  } catch (err) { next(err); }
});

router.get('/overdue', async (req, res, next) => {
  try {
    res.json({ items: await overdue(req.business.id) });
  } catch (err) { next(err); }
});

module.exports = router;
