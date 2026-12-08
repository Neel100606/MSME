const express = require('express');
const { z } = require('zod');
const { validate } = require('../../middleware/validate');
const { isoDate } = require('../common/schemas');
const { aging } = require('./service');

const querySchema = z.object({
  type: z.enum(['receivable', 'payable']).default('receivable'),
  as_of: isoDate.default(() => new Date().toISOString().slice(0, 10)),
});

const router = express.Router({ mergeParams: true });

router.get('/', validate(querySchema, 'query'), async (req, res, next) => {
  try {
    res.json(await aging(req.business.id, { type: req.query.type, asOf: req.query.as_of }));
  } catch (err) { next(err); }
});

module.exports = router;
