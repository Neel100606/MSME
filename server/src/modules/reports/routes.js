const express = require('express');
const { z } = require('zod');
const { validate } = require('../../middleware/validate');
const { isoDate } = require('../common/schemas');
const db = require('../../config/db');
const { REPORTS } = require('./data');
const { toCsv, toXlsx, toPdf } = require('./render');
const { badRequest, notFound } = require('../../utils/httpError');

const router = express.Router({ mergeParams: true });

const query = z.object({
  format: z.enum(['csv', 'xlsx', 'pdf']).default('csv'),
  from: isoDate.optional(),
  to: isoDate.optional(),
  as_of: isoDate.default(() => new Date().toISOString().slice(0, 10)),
}).refine((q) => !q.from || !q.to || q.from <= q.to, 'from must be on or before to');

const MIME = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

router.get('/', (_req, res) => {
  res.json({ items: Object.entries(REPORTS).map(([key, r]) => ({ key, title: r.title })) });
});

router.get('/:key', validate(query, 'query'), async (req, res, next) => {
  try {
    const report = REPORTS[req.params.key];
    if (!report) throw notFound('Unknown report');
    const { format, from, to, as_of } = req.query;
    if (format !== 'csv' && format !== 'xlsx' && format !== 'pdf') throw badRequest('Unsupported format');

    const data = await report.build(req.business.id, { from, to, asOf: as_of });
    const businessName = (await db('businesses').where({ id: req.business.id }).first('name')).name;
    const stamp = new Date().toISOString().slice(0, 10);
    const file = `${req.params.key}-${stamp}.${format}`;

    const body = format === 'csv' ? toCsv(data)
      : format === 'xlsx' ? await toXlsx(data)
      : await toPdf(data, businessName);

    res.setHeader('Content-Type', MIME[format]);
    res.setHeader('Content-Disposition', `attachment; filename="${file}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(body);
  } catch (err) { next(err); }
});

module.exports = router;
