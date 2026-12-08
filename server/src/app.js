const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const env = require('./config/env');
const authRoutes = require('./modules/auth/routes');
const businessRoutes = require('./modules/businesses/routes');
const rateLimit = require('express-rate-limit');
const { errorHandler } = require('./middleware/errorHandler');

/**
 * options.authLimit: login/register attempts per 15 minutes per IP (brute-force protection).
 * options.copilotLimit: Copilot questions per minute per IP (protects the model budget).
 */
function createApp({ authLimit = 20, copilotLimit = 30 } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: env.CLIENT_ORIGIN, exposedHeaders: ['Content-Disposition'] }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: authLimit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many attempts. Try again in a few minutes.' },
  }), authRoutes);
  app.use('/api/businesses/:businessId/copilot/ask', rateLimit({
    windowMs: 60 * 1000,
    limit: copilotLimit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'You are asking questions too quickly. Wait a moment.' },
  }));
  app.use('/api/businesses', businessRoutes);

  app.use((req, res) => res.status(404).json({ error: 'Route not found' }));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
