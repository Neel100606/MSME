const db = require('../config/db');
const { notFound, badRequest } = require('../utils/httpError');

/**
 * Resolves :businessId and confirms the logged-in user owns it.
 * Returns 404 (not 403) for other users' businesses so IDs are not probed.
 * Attaches req.business = { id, owner_user_id, ... }.
 * Every business-scoped query must use req.business.id.
 */
async function requireBusinessAccess(req, _res, next) {
  try {
    const raw = req.params.businessId;
    if (!/^\d+$/.test(raw || '')) throw badRequest('Invalid business id');
    const business = await db('businesses')
      .where({ id: raw, owner_user_id: req.user.id })
      .first();
    if (!business) throw notFound('Business not found');
    req.business = business;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { requireBusinessAccess };
