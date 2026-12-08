const crypto = require('crypto');
const path = require('path');
const db = require('../../config/db');
const storage = require('../../storage');
const { detectType, MAX_BYTES, ALLOWED } = require('./fileCheck');
const { badRequest, notFound } = require('../../utils/httpError');

/** Which table each entity_type points at, so links are checked against this business. */
const ENTITY_TABLES = {
  customer: 'customers',
  supplier: 'suppliers',
  invoice: 'sales_invoices',
  bill: 'purchase_bills',
  receipt: 'payments_received',
  supplier_payment: 'payments_made',
  expense: 'expenses',
};

const present = (r) => ({
  id: String(r.id),
  entity_type: r.entity_type,
  entity_id: String(r.entity_id),
  original_name: r.original_name,
  mime_type: r.mime_type,
  size_bytes: Number(r.size_bytes),
  sha256: r.sha256,
  created_at: r.created_at,
});

/** Strips path parts and control characters so the name is safe to show and to send back. */
function safeName(name) {
  const base = path.basename(String(name || 'document'));
  const cleaned = base.replace(/[\x00-\x1f\x7f"\\]/g, '_').slice(0, 200);
  return cleaned || 'document';
}

async function assertEntity(businessId, entityType, entityId) {
  const table = ENTITY_TABLES[entityType];
  if (!table) throw badRequest('Unknown entity_type');
  const row = await db(table).where({ business_id: businessId, id: entityId }).first('id');
  if (!row) throw badRequest(`${entityType} does not belong to this business`);
}

async function upload(businessId, { entity_type, entity_id, file }) {
  if (!file || !file.buffer || file.buffer.length === 0) throw badRequest('A file is required');
  if (file.buffer.length > MAX_BYTES) throw badRequest('File is larger than the 10 MB limit');
  const mime = detectType(file.buffer);
  if (!mime) throw badRequest('Only PDF, JPG and PNG files are accepted');
  await assertEntity(businessId, entity_type, entity_id);

  const key = `${businessId}/${crypto.randomUUID()}.${ALLOWED[mime].ext}`;
  const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
  await storage.put(key, file.buffer, mime);
  try {
    const [row] = await db('documents').insert({
      business_id: businessId,
      entity_type,
      entity_id,
      storage_key: key,
      original_name: safeName(file.originalname),
      mime_type: mime,
      size_bytes: file.buffer.length,
      sha256,
    }).returning('*');
    return present(row);
  } catch (err) {
    await storage.remove(key).catch(() => {}); // don't leave an orphan file if the DB insert failed
    throw err;
  }
}

async function list(businessId, { entity_type, entity_id }) {
  const q = db('documents').where({ business_id: businessId }).orderBy('id', 'desc');
  if (entity_type) q.where({ entity_type });
  if (entity_id) q.where({ entity_id });
  return (await q).map(present);
}

async function load(businessId, id) {
  const row = await db('documents').where({ business_id: businessId, id }).first();
  if (!row) throw notFound('Document not found');
  return row;
}

async function download(businessId, id) {
  const row = await load(businessId, id);
  const buffer = await storage.get(row.storage_key);
  return { buffer, mime: row.mime_type, name: row.original_name };
}

async function remove(businessId, id) {
  const row = await load(businessId, id);
  await db('documents').where({ id: row.id }).del();
  await storage.remove(row.storage_key).catch((e) => console.error('storage cleanup failed', e));
}

module.exports = { upload, list, download, remove, present, ENTITY_TABLES };
