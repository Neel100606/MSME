const express = require('express');
const { z } = require('zod');
const { validate } = require('../../middleware/validate');
const ai = require('../../clients/aiServiceClient');
const service = require('./service');

const router = express.Router({ mergeParams: true });

router.get('/status', async (_req, res) => {
  res.json({ available: await ai.health() });
});

router.get('/cash-forecast', validate(z.object({
  horizon: z.coerce.number().refine((n) => [7, 30, 90].includes(n), 'horizon must be 7, 30 or 90').default(30),
}), 'query'), async (req, res, next) => {
  try {
    res.json(await service.cashForecast(req.business.id, req.query.horizon));
  } catch (err) { next(err); }
});

router.get('/customer-risk', async (req, res, next) => {
  try {
    res.json(await service.customerRisk(req.business.id));
  } catch (err) { next(err); }
});

router.get('/expense-anomalies', async (req, res, next) => {
  try {
    res.json(await service.expenseAnomalies(req.business.id));
  } catch (err) { next(err); }
});

module.exports = router;
