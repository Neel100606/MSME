const express = require('express');
const { z } = require('zod');
const { validate } = require('../../middleware/validate');
const ai = require('../../clients/aiServiceClient');
const mlService = require('../ml/service');

const router = express.Router({ mergeParams: true });

const askSchema = z.object({
  question: z.string().trim().min(1, 'Ask a question').max(500, 'Keep questions under 500 characters'),
});

/**
 * Orchestrates one question:
 *  1. The Python service classifies the intent (no data access).
 *  2. Express runs the model the intent needs, scoped to this business.
 *  3. The Python service answers from read-only, business-scoped queries plus those model results.
 */
router.post('/ask', validate(askSchema), async (req, res, next) => {
  try {
    const bid = req.business.id;
    const question = req.body.question;
    const { intent, params = {}, needs = [] } = await ai.post('/copilot/intent', { question });

    const forecast = needs.includes('forecast')
      ? await mlService.cashForecast(bid, params.horizon || 30).catch(() => null)
      : null;
    const risk = needs.includes('risk')
      ? await mlService.customerRisk(bid).catch(() => null)
      : null;

    const result = await ai.post('/copilot/answer', {
      business_id: Number(bid),
      question,
      intent,
      params,
      forecast,
      risk,
    });
    res.json({ intent: result.intent, text: result.text, facts: result.facts });
  } catch (err) { next(err); }
});

module.exports = router;
