const express = require('express');
const { validate } = require('../../middleware/validate');
const { documentCreateSchema, paymentCreateSchema, allocateSchema } = require('./docSchemas');


/** Document routes: list, create, get, void. */
function documentRouter(service, partyField) {
  const router = express.Router({ mergeParams: true });
  router.get('/', async (req, res, next) => {
    try {
      res.json({ items: await service.list(req.business.id, { status: req.query.status, party: req.query[partyField] }) });
    } catch (err) { next(err); }
  });
  router.post('/', validate(documentCreateSchema(partyField)), async (req, res, next) => {
    try {
      res.status(201).json({ item: await service.create(req.business.id, req.body) });
    } catch (err) { next(err); }
  });
  router.get('/:id', async (req, res, next) => {
    try {
      res.json({ item: await service.get(req.business.id, req.params.id) });
    } catch (err) { next(err); }
  });
  router.post('/:id/void', async (req, res, next) => {
    try {
      res.json({ item: await service.voidDoc(req.business.id, req.params.id) });
    } catch (err) { next(err); }
  });
  return router;
}

/** Payment routes: list, record payment (optionally with allocations), get, allocate later. */
function paymentRouter(service, partyField) {
  const router = express.Router({ mergeParams: true });
  router.get('/', async (req, res, next) => {
    try {
      res.json({ items: await service.list(req.business.id, { party: req.query[partyField] }) });
    } catch (err) { next(err); }
  });
  router.post('/', validate(paymentCreateSchema(partyField)), async (req, res, next) => {
    try {
      res.status(201).json({ item: await service.create(req.business.id, req.body) });
    } catch (err) { next(err); }
  });
  router.get('/:id', async (req, res, next) => {
    try {
      res.json({ item: await service.get(req.business.id, req.params.id) });
    } catch (err) { next(err); }
  });
  router.post('/:id/allocations', validate(allocateSchema), async (req, res, next) => {
    try {
      res.status(201).json({ item: await service.addAllocations(req.business.id, req.params.id, req.body.allocations) });
    } catch (err) { next(err); }
  });
  return router;
}

module.exports = { documentRouter, paymentRouter };
