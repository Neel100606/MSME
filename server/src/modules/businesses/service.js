const db = require('../../config/db');
const { conflict } = require('../../utils/httpError');

/** Shapes a DB row for the API: NUMERIC comes back as string, so convert. */
function present(row) {
  return {
    ...row,
    id: String(row.id),
    owner_user_id: String(row.owner_user_id),
    opening_cash_balance: Number(row.opening_cash_balance),
  };
}

async function assertGstinFree(gstin, ownerId, exceptId) {
  if (!gstin) return;
  const q = db('businesses').where({ gstin, owner_user_id: ownerId });
  if (exceptId) q.whereNot({ id: exceptId });
  if (await q.first()) throw conflict('You already registered a business with this GSTIN');
}

async function listForUser(userId) {
  const rows = await db('businesses').where({ owner_user_id: userId }).orderBy('id');
  return rows.map(present);
}

async function create(userId, data) {
  await assertGstinFree(data.gstin, userId);
  const [row] = await db('businesses')
    .insert({ ...data, owner_user_id: userId })
    .returning('*');
  return present(row);
}

function get(business) {
  return present(business);
}

async function update(business, data) {
  await assertGstinFree(data.gstin, business.owner_user_id, business.id);
  const [row] = await db('businesses')
    .where({ id: business.id })
    .update({ ...data, updated_at: db.fn.now() })
    .returning('*');
  return present(row);
}

module.exports = { listForUser, create, get, update };
