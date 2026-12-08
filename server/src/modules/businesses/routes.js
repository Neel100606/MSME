const express = require('express');
const { requireAuth } = require('../../middleware/auth');
const { requireBusinessAccess } = require('../../middleware/businessScope');
const { validate } = require('../../middleware/validate');
const { createBusinessSchema, updateBusinessSchema } = require('./schemas');
const service = require('./service');
const scoped = require('./scoped');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    res.json({ businesses: await service.listForUser(req.user.id) });
  } catch (err) {
    next(err);
  }
});

router.post('/', validate(createBusinessSchema), async (req, res, next) => {
  try {
    res.status(201).json({ business: await service.create(req.user.id, req.body) });
  } catch (err) {
    next(err);
  }
});

router.get('/:businessId', requireBusinessAccess, (req, res) => {
  res.json({ business: service.get(req.business) });
});

router.patch('/:businessId', requireBusinessAccess, validate(updateBusinessSchema), async (req, res, next) => {
  try {
    res.json({ business: await service.update(req.business, req.body) });
  } catch (err) {
    next(err);
  }
});

// Business-scoped feature modules (customers, invoices, ...).
router.use('/:businessId', scoped);

module.exports = router;
