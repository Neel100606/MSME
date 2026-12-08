const express = require('express');
const db = require('../../config/db');
const { makeMasterRouter } = require('../common/masterCrud');
const { validate } = require('../../middleware/validate');
const { notFound, badRequest } = require('../../utils/httpError');
const { createSchema, updateSchema, supplierMaterialSchema } = require('./schemas');

const present = (r) => ({ ...r, id: String(r.id), business_id: String(r.business_id) });
const router = makeMasterRouter({ table: 'suppliers', createSchema, updateSchema, present });

/** Materials this supplier provides, with supplier-specific price. */
const mappingRows = (businessId, supplierId) => db('supplier_materials as sm')
  .join('materials as m', function join() {
    this.on('m.business_id', 'sm.business_id').andOn('m.id', 'sm.material_id');
  })
  .where({ 'sm.business_id': businessId, 'sm.supplier_id': supplierId })
  .select('sm.id', 'sm.material_id', 'm.name as material_name', 'm.unit', 'sm.unit_price')
  .orderBy('m.name');

const mapPresent = (r) => ({
  id: String(r.id),
  material_id: String(r.material_id),
  material_name: r.material_name,
  unit: r.unit,
  unit_price: r.unit_price === null ? null : Number(r.unit_price),
});

async function requireSupplier(businessId, supplierId) {
  const s = await db('suppliers').where({ business_id: businessId, id: supplierId }).first();
  if (!s) throw notFound('Supplier not found');
  return s;
}

router.get('/:id/materials', async (req, res, next) => {
  try {
    await requireSupplier(req.business.id, req.params.id);
    res.json({ items: (await mappingRows(req.business.id, req.params.id)).map(mapPresent) });
  } catch (err) { next(err); }
});

// Adds a material to a supplier, or updates the price if the mapping already exists.
router.put('/:id/materials', validate(supplierMaterialSchema), async (req, res, next) => {
  try {
    await requireSupplier(req.business.id, req.params.id);
    const material = await db('materials').where({ business_id: req.business.id, id: req.body.material_id }).first();
    if (!material) throw badRequest('Material does not belong to this business');
    await db('supplier_materials')
      .insert({
        business_id: req.business.id,
        supplier_id: req.params.id,
        material_id: req.body.material_id,
        unit_price: req.body.unit_price ?? null,
      })
      .onConflict(['business_id', 'supplier_id', 'material_id'])
      .merge({ unit_price: req.body.unit_price ?? null, updated_at: db.fn.now() });
    const rows = await mappingRows(req.business.id, req.params.id);
    res.json({ items: rows.map(mapPresent) });
  } catch (err) { next(err); }
});

router.delete('/:id/materials/:materialId', async (req, res, next) => {
  try {
    await requireSupplier(req.business.id, req.params.id);
    const n = await db('supplier_materials')
      .where({ business_id: req.business.id, supplier_id: req.params.id, material_id: req.params.materialId })
      .del();
    if (!n) throw notFound('Mapping not found');
    res.status(204).end();
  } catch (err) { next(err); }
});

// "Who supplies this material?" for sourcing comparisons.
router.get('/by-material/:materialId', async (req, res, next) => {
  try {
    const rows = await db('supplier_materials as sm')
      .join('suppliers as s', function join() {
        this.on('s.business_id', 'sm.business_id').andOn('s.id', 'sm.supplier_id');
      })
      .where({ 'sm.business_id': req.business.id, 'sm.material_id': req.params.materialId })
      .select('s.id as supplier_id', 's.name as supplier_name', 'sm.unit_price')
      .orderByRaw('sm.unit_price ASC NULLS LAST');
    res.json({
      items: rows.map((r) => ({ supplier_id: String(r.supplier_id), supplier_name: r.supplier_name, unit_price: r.unit_price === null ? null : Number(r.unit_price) })),
    });
  } catch (err) { next(err); }
});

module.exports = router;
