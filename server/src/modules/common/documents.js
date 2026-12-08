const db = require('../../config/db');
const { toPaise, round2, fromNumeric } = require('../../utils/money');
const { notFound, badRequest, conflict } = require('../../utils/httpError');

/**
 * Shared logic for sales invoices (AR) and purchase bills (AP).
 * cfg: { doc, lines, party, partyTable, numberCol, prefix, allocTable, paymentTable }
 */
function buildDocumentService(cfg) {
  const { doc, lines, party, partyTable, numberCol, prefix, allocTable } = cfg;

  const settledSubquery = (businessId) => db(allocTable)
    .where({ business_id: businessId })
    .select(`${cfg.allocDocCol}`)
    .sum('amount as settled')
    .groupBy(cfg.allocDocCol)
    .as('s');

  const baseQuery = (businessId) => db(`${doc} as d`)
    .join(`${partyTable} as p`, function join() {
      this.on('p.business_id', 'd.business_id').andOn(`p.id`, `d.${party}`);
    })
    .leftJoin(settledSubquery(businessId), `s.${cfg.allocDocCol}`, `d.id`)
    .where('d.business_id', businessId)
    .select(
      'd.*',
      'p.name as party_name',
      db.raw('COALESCE(s.settled, 0) AS settled_amount'),
      db.raw('CASE WHEN d.status = \'void\' THEN 0 ELSE d.total_amount - COALESCE(s.settled, 0) END AS outstanding_amount'),
    );

  const present = (r) => ({
    id: String(r.id),
    business_id: String(r.business_id),
    [party]: String(r[party]),
    party_name: r.party_name,
    [numberCol]: r[numberCol],
    issue_date: r[cfg.issueDateCol],
    due_date: r.due_date,
    total_amount: Number(r.total_amount),
    settled_amount: Number(r.settled_amount),
    outstanding_amount: Number(r.outstanding_amount),
    status: r.status,
    notes: r.notes,
  });

  async function list(businessId, { status, party: partyId } = {}) {
    const q = baseQuery(businessId).orderBy(`d.${cfg.issueDateCol}`, 'desc').orderBy('d.id', 'desc');
    if (status) q.where('d.status', status);
    if (partyId) q.where(`d.${party}`, partyId);
    return (await q).map(present);
  }

  async function get(businessId, id) {
    const row = await baseQuery(businessId).where('d.id', id).first();
    if (!row) throw notFound(`${cfg.label} not found`);
    const lineRows = await db(lines).where({ business_id: businessId, [cfg.lineParent]: id }).orderBy('id');
    return {
      ...present(row),
      lines: lineRows.map((l) => ({
        id: String(l.id),
        material_id: l.material_id === null ? null : String(l.material_id),
        description: l.description,
        qty: Number(l.qty),
        rate: Number(l.rate),
        amount: Number(l.amount),
      })),
    };
  }

  /**
   * Creates a document with lines. Totals are computed on the server; the client's total is never trusted.
   * Numbering is serialized by locking the business row, so numbers never collide.
   */
  async function create(businessId, input) {
    const id = await db.transaction(async (trx) => {
      await trx('businesses').where({ id: businessId }).forUpdate().first();

      const partyRow = await trx(partyTable).where({ business_id: businessId, id: input[party] }).first();
      if (!partyRow) throw badRequest(`${cfg.partyLabel} does not belong to this business`);

      const materialIds = [...new Set(input.lines.map((l) => l.material_id).filter(Boolean))];
      if (materialIds.length) {
        const found = await trx('materials').where({ business_id: businessId }).whereIn('id', materialIds).select('id');
        if (found.length !== materialIds.length) throw badRequest('One or more materials do not belong to this business');
      }

      let totalPaise = 0;
      const lineRows = input.lines.map((l) => {
        const amount = round2(l.qty * l.rate);
        totalPaise += toPaise(amount);
        return {
          business_id: businessId,
          material_id: l.material_id || null,
          description: l.description,
          qty: l.qty,
          rate: l.rate,
          amount,
        };
      });

      const [{ count }] = await trx(doc).where({ business_id: businessId }).count('id as count');
      const number = `${prefix}-${String(Number(count) + 1).padStart(5, '0')}`;

      const [created] = await trx(doc).insert({
        business_id: businessId,
        [party]: input[party],
        [numberCol]: number,
        [cfg.issueDateCol]: input.issue_date,
        due_date: input.due_date,
        total_amount: totalPaise / 100,
        notes: input.notes || null,
      }).returning('*');

      await trx(lines).insert(lineRows.map((l) => ({ ...l, [cfg.lineParent]: created.id })));
      return created.id;
    });
    // Read after commit so the query sees the committed rows.
    return get(businessId, id);
  }

  /** Voids a document. Refused once any payment has been allocated to it. */
  async function voidDoc(businessId, id) {
    await db.transaction(async (trx) => {
      const row = await trx(doc).where({ business_id: businessId, id }).forUpdate().first();
      if (!row) throw notFound(`${cfg.label} not found`);
      if (row.status === 'void') throw conflict('Already voided');
      const [{ settled }] = await trx(allocTable)
        .where({ business_id: businessId, [cfg.allocDocCol]: id })
        .sum('amount as settled');
      if (fromNumeric(settled) > 0) throw conflict('Cannot void: payments are already allocated to it. Remove the allocations first.');
      await trx(doc).where({ id }).update({ status: 'void', updated_at: trx.fn.now() });
    });
    return get(businessId, id);
  }

  return { list, get, create, voidDoc, present };
}

module.exports = { buildDocumentService };
