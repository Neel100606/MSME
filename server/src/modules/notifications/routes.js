const express = require('express');
const db = require('../../config/db');
const { generate } = require('./generator');
const { notFound } = require('../../utils/httpError');

const router = express.Router({ mergeParams: true });

const present = (n) => ({
  id: String(n.id),
  type: n.type,
  title: n.title,
  message: n.message,
  created_at: n.created_at,
  read: n.read_at !== null,
});

router.get('/', async (req, res, next) => {
  try {
    const rows = await db('notifications').where({ business_id: req.business.id })
      .orderByRaw('read_at IS NOT NULL, created_at DESC').limit(100);
    const unread = await db('notifications').where({ business_id: req.business.id }).whereNull('read_at').count('id as c');
    res.json({ items: rows.map(present), unread: Number(unread[0].c) });
  } catch (err) { next(err); }
});

// Re-checks the ledger and adds any new alerts. Safe to call repeatedly.
router.post('/refresh', async (req, res, next) => {
  try {
    const result = await generate(req.business.id);
    res.json(result);
  } catch (err) { next(err); }
});

router.post('/:id/read', async (req, res, next) => {
  try {
    const n = await db('notifications').where({ business_id: req.business.id, id: req.params.id })
      .update({ read_at: db.fn.now() });
    if (!n) throw notFound('Notification not found');
    res.status(204).end();
  } catch (err) { next(err); }
});

router.post('/read-all', async (req, res, next) => {
  try {
    await db('notifications').where({ business_id: req.business.id }).whereNull('read_at').update({ read_at: db.fn.now() });
    res.status(204).end();
  } catch (err) { next(err); }
});

module.exports = router;
