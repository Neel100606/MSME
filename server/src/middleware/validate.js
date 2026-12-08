const { badRequest } = require('../utils/httpError');

/**
 * Validates req.body, req.query, or req.params with a zod schema.
 * The parsed value replaces the original, so coercions and defaults apply.
 * Express 5 makes req.query a getter, so it is redefined rather than assigned.
 */
const validate = (schema, source = 'body') => (req, _res, next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) {
    return next(badRequest('Validation failed', result.error.issues.map((i) => ({
      path: i.path.join('.'),
      message: i.message,
    }))));
  }
  if (source === 'query') {
    Object.defineProperty(req, 'query', { value: result.data, writable: true, enumerable: true, configurable: true });
  } else {
    req[source] = result.data;
  }
  return next();
};

module.exports = { validate };
