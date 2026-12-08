const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { unauthorized } = require('../utils/httpError');

/** Verifies the Bearer JWT and attaches req.user = { id }. */
function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return next(unauthorized());
  try {
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
    req.user = { id: String(payload.sub) };
    return next();
  } catch {
    return next(unauthorized('Invalid or expired token'));
  }
}

module.exports = { requireAuth };
