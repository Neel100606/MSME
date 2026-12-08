const express = require('express');
const { summary } = require('./service');
const { isoDate } = require('../common/schemas');
const { validate } = require('../../middleware/validate');
const { z } = require('zod');

const querySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
}).refine((q) => !q.from || !q.to || q.from <= q.to, 'from must be on or before to');

const router = express.Router({ mergeParams: true });

router.get('/', validate(querySchema, 'query'), async (req, res, next) => {
  try {
    res.json(await summary(req.business.id, req.query));
  } catch (err) { next(err); }
});

module.exports = router;
