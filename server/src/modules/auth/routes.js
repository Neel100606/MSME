const express = require('express');
const { validate } = require('../../middleware/validate');
const { requireAuth } = require('../../middleware/auth');
const { registerSchema, loginSchema } = require('./schemas');
const service = require('./service');

const router = express.Router();

router.post('/register', validate(registerSchema), async (req, res, next) => {
  try {
    res.status(201).json(await service.register(req.body));
  } catch (err) {
    next(err);
  }
});

router.post('/login', validate(loginSchema), async (req, res, next) => {
  try {
    res.json(await service.login(req.body));
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    res.json({ user: await service.getUser(req.user.id) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
