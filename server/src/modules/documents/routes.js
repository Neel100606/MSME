const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const { validate } = require('../../middleware/validate');
const { MAX_BYTES } = require('./fileCheck');
const { ENTITY_TABLES } = require('./service');
const service = require('./service');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });
const router = express.Router({ mergeParams: true });

const uploadFields = z.object({
  entity_type: z.enum(Object.keys(ENTITY_TABLES)),
  entity_id: z.coerce.number().int().positive(),
});

router.post('/', upload.single('file'), validate(uploadFields), async (req, res, next) => {
  try {
    const item = await service.upload(req.business.id, { ...req.body, file: req.file });
    res.status(201).json({ item });
  } catch (err) { next(err); }
});

router.get('/', async (req, res, next) => {
  try {
    res.json({ items: await service.list(req.business.id, req.query) });
  } catch (err) { next(err); }
});

router.get('/:id/content', async (req, res, next) => {
  try {
    const { buffer, mime, name } = await service.download(req.business.id, req.params.id);
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('Content-Disposition', `inline; filename="${name}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(buffer);
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await service.remove(req.business.id, req.params.id);
    res.status(204).end();
  } catch (err) { next(err); }
});

module.exports = router;
