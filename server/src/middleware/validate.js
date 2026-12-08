const { badRequest } = require('../utils/httpError');

/** Validates req.body (or a chosen part of req) with a zod schema. */
const validate = (schema, source = 'body') => (req, _res, next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) {
    return next(badRequest('Validation failed', result.error.issues.map((i) => ({
      path: i.path.join('.'),
      message: i.message,
    }))));
  }
  req[source] = result.data;
  return next();
};

module.exports = { validate };
