const db = require('../../config/db');
const { toPaise, fromNumeric } = require('../../utils/money');
const { notFound, badRequest, conflict } = require('../../utils/httpError');

/**
 * Shared logic for cash received from customers and cash paid to suppliers.
 * cfg: { payment, alloc, party, partyTable, doc, docParentCol, docDateCol, docTotalCol, label }
 */
function buildPaymentService(cfg) {
  const { payment, alloc, party, partyTable, doc, label } = cfg;

  const allocatedSubquery = (businessId) => db(alloc)
    .where({ business_id: businessId })
    .select(`${cfg.allocPaymentCol}`)
    .sum('amount as allocated')
    .groupBy(cfg.allocPaymentCol)
    .as('a');

  const baseQuery = (businessId) => db(`${payment} as p`)
    .join(`${partyTable} as c`, function join() {
      this.on('c.business_id', 'p.business_id').andOn('c.id', `p.${party}`);
    })
    .leftJoin(allocatedSubquery(businessId), `a.${cfg.allocPaymentCol}`, 'p.id')
    .where('p.business_id', businessId)
    .select(
      'p.*',
      'c.name as party_name',
      db.raw('COALESCE(a.allocated, 0) AS allocated_amount'),
      db.raw('p.amount - COALESCE(a.allocated, 0) AS unallocated_amount'),
    );

  const present = (r) => ({
    id: String(r.id),
    business_id: String(r.business_id),
    [party]: String(r[party]),
    party_name: r.party_name,
    amount: Number(r.amount),
    allocated_amount: Number(r.allocated_amount),
    unallocated_amount: Number(r.unallocated_amount),
    date: cfg.dateValue(r),
    method: r.method,
    reference: r.reference,
  });

  async function list(businessId, { party: partyId } = {}) {
    const q = baseQuery(businessId).orderBy(`p.${cfg.dateCol}`, 'desc').orderBy('p.id', 'desc');
    if (partyId) q.where(`p.${party}`, partyId);
    return (await q).map(present);
  }

  async function get(businessId, id) {
    const row = await baseQuery(businessId).where('p.id', id).first();
    if (!row) throw notFound(`${label} not found`);
    const allocRows = await db(`${alloc} as a`)
      .join(`${doc} as d`, function join() {
        this.on('d.business_id', 'a.business_id').andOn('d.id', `a.${cfg.allocDocCol}`);
      })
      .where({ 'a.business_id': businessId, [`a.${cfg.allocPaymentCol}`]: id })
      .select('a.id', `a.${cfg.allocDocCol} as doc_id`, `d.${cfg.docNumberCol} as doc_number`, 'a.amount');
    return {
      ...present(row),
      allocations: allocRows.map((a) => ({
        id: String(a.id),
        doc_id: String(a.doc_id),
        doc_number: a.doc_number,
        amount: Number(a.amount),
      })),
    };
  }

  /**
   * Allocates part of a payment to documents of the same party.
   * Locks each document row so concurrent payments cannot over-settle it.
   */
  async function allocate(trx, businessId, paymentRow, allocations) {
    const [{ allocated }] = await trx(alloc)
      .where({ business_id: businessId, [cfg.allocPaymentCol]: paymentRow.id })
      .sum('amount as allocated');
    let remainingPaise = toPaise(paymentRow.amount) - toPaise(fromNumeric(allocated) || 0);

    const requested = allocations.reduce((s, a) => s + toPaise(a.amount), 0);
    if (requested > remainingPaise) {
      throw badRequest(`Allocations (${requested / 100}) exceed the unallocated amount (${remainingPaise / 100})`);
    }

    for (const a of allocations) {
      const docRow = await trx(doc)
        .where({ business_id: businessId, id: a.doc_id, [party]: paymentRow[party] })
        .forUpdate()
        .first();
      if (!docRow) throw badRequest(`Document ${a.doc_id} not found for this ${cfg.partyWord}`);
      if (docRow.status === 'void') throw badRequest(`Document ${docRow.id} is void`);

      const [{ settled }] = await trx(alloc)
        .where({ business_id: businessId, [cfg.allocDocCol]: docRow.id })
        .sum('amount as settled');
      const outstandingPaise = toPaise(docRow.total_amount) - toPaise(fromNumeric(settled) || 0);
      if (toPaise(a.amount) > outstandingPaise) {
        throw badRequest(`Amount ${a.amount} exceeds the outstanding ${outstandingPaise / 100} on document ${docRow.id}`);
      }

      await trx(alloc).insert({
        business_id: businessId,
        [party]: paymentRow[party],
        [cfg.allocPaymentCol]: paymentRow.id,
        [cfg.allocDocCol]: docRow.id,
        amount: toPaise(a.amount) / 100,
      });
      remainingPaise -= toPaise(a.amount);
    }
  }

  async function create(businessId, input) {
    const id = await db.transaction(async (trx) => {
      const partyRow = await trx(partyTable).where({ business_id: businessId, id: input[party] }).first();
      if (!partyRow) throw badRequest(`${cfg.partyWord} does not belong to this business`);

      const [row] = await trx(payment).insert({
        business_id: businessId,
        [party]: input[party],
        amount: input.amount,
        [cfg.dateCol]: input.date,
        method: input.method || 'bank_transfer',
        reference: input.reference || null,
      }).returning('*');

      if (input.allocations && input.allocations.length) {
        await allocate(trx, businessId, row, input.allocations);
      }
      return row.id;
    });
    return get(businessId, id);
  }

  async function addAllocations(businessId, id, allocations) {
    await db.transaction(async (trx) => {
      const row = await trx(payment).where({ business_id: businessId, id }).forUpdate().first();
      if (!row) throw notFound(`${label} not found`);
      await allocate(trx, businessId, row, allocations);
    });
    return get(businessId, id);
  }

  return { list, get, create, addAllocations, present };
}

module.exports = { buildPaymentService };
