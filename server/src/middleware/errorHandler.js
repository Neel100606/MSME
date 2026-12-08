const env = require('../config/env');

// Postgres error codes we translate into clean HTTP responses.
const PG_MAP = {
  '23505': [409, 'A record with the same unique value already exists'],
  '23503': [409, 'This record is linked to other records and cannot be changed or removed'],
  '23514': [400, 'A value violates a business rule'],
  '22P02': [400, 'Invalid identifier or value format'],
};

// eslint-disable-next-line no-unused-vars
function errorHandler(err, _req, res, _next) {
  let status = err.status || 500;
  let message = err.message;
  if (err.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    message = 'File is larger than the 10 MB limit';
  } else if (err.code === 'LIMIT_UNEXPECTED_FILE') {
    status = 400;
    message = 'Upload a single file in the "file" field';
  } else if (PG_MAP[err.code]) {
    [status, message] = PG_MAP[err.code];
  }
  if (status >= 500) console.error(err);
  res.status(status).json({
    error: status >= 500 && env.NODE_ENV === 'production' ? 'Internal server error' : message,
    ...(err.details ? { details: err.details } : {}),
  });
}

module.exports = { errorHandler };
