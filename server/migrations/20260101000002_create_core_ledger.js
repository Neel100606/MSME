/**
 * Phase 2: masters and transactions.
 *
 * Accounting rules encoded here:
 *  - Revenue lives in sales_invoices (+ lines). Cash in lives in payments_received.
 *    They are never summed into the same figure.
 *  - Cash out to suppliers lives in payments_made. Bills are purchases, not cash.
 *  - Partial payments are recorded through allocation rows, so one payment can
 *    settle several invoices and one invoice can be settled by several payments.
 *  - Composite foreign keys include business_id, so a row can only link to
 *    another row in the same business. Allocations also carry customer_id or
 *    supplier_id so a payment can only settle that party's own invoices/bills.
 */
exports.up = async function (knex) {
  // ---- Masters -------------------------------------------------------------
  await knex.schema.createTable('customers', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable().references('id').inTable('businesses').onDelete('CASCADE');
    t.string('name', 200).notNullable();
    t.string('phone', 30).nullable();
    t.string('email', 255).nullable();
    t.text('address').nullable();
    t.string('gstin', 15).nullable();
    t.specificType('credit_limit', 'NUMERIC(14,2)').notNullable().defaultTo(0);
    t.timestamps(true, true);
    t.unique(['business_id', 'id']);
    t.index(['business_id', 'name']);
  });

  await knex.schema.createTable('suppliers', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable().references('id').inTable('businesses').onDelete('CASCADE');
    t.string('name', 200).notNullable();
    t.string('phone', 30).nullable();
    t.string('email', 255).nullable();
    t.text('address').nullable();
    t.string('gstin', 15).nullable();
    t.timestamps(true, true);
    t.unique(['business_id', 'id']);
    t.index(['business_id', 'name']);
  });

  await knex.schema.createTable('materials', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable().references('id').inTable('businesses').onDelete('CASCADE');
    t.string('name', 200).notNullable();
    t.string('unit', 30).notNullable().defaultTo('pcs');
    t.timestamps(true, true);
    t.unique(['business_id', 'id']);
    t.unique(['business_id', 'name']);
  });

  // Which supplier provides which material, and at what price.
  await knex.schema.createTable('supplier_materials', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable();
    t.bigInteger('supplier_id').notNullable();
    t.bigInteger('material_id').notNullable();
    t.specificType('unit_price', 'NUMERIC(14,2)').nullable();
    t.timestamps(true, true);
    t.foreign(['business_id']).references('id').inTable('businesses').onDelete('CASCADE');
    t.foreign(['business_id', 'supplier_id']).references(['business_id', 'id']).inTable('suppliers').onDelete('CASCADE');
    t.foreign(['business_id', 'material_id']).references(['business_id', 'id']).inTable('materials').onDelete('CASCADE');
    t.unique(['business_id', 'supplier_id', 'material_id']);
    t.index(['business_id', 'material_id']);
  });

  await knex.schema.createTable('expense_categories', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable().references('id').inTable('businesses').onDelete('CASCADE');
    t.string('name', 100).notNullable();
    t.timestamps(true, true);
    t.unique(['business_id', 'id']);
    t.unique(['business_id', 'name']);
  });

  // ---- Sales (revenue) -----------------------------------------------------
  await knex.schema.createTable('sales_invoices', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable().references('id').inTable('businesses').onDelete('CASCADE');
    t.bigInteger('customer_id').notNullable();
    t.string('invoice_number', 50).notNullable();
    t.date('invoice_date').notNullable();
    t.date('due_date').notNullable();
    t.specificType('total_amount', 'NUMERIC(14,2)').notNullable().defaultTo(0);
    t.string('status', 20).notNullable().defaultTo('open'); // open | void
    t.text('notes').nullable();
    t.timestamps(true, true);
    t.foreign(['business_id', 'customer_id']).references(['business_id', 'id']).inTable('customers');
    t.unique(['business_id', 'id']);
    t.unique(['business_id', 'invoice_number']);
    t.unique(['business_id', 'customer_id', 'id']); // target for allocation FK
    t.index(['business_id', 'invoice_date']);
    t.index(['business_id', 'customer_id']);
  });
  await knex.raw(`ALTER TABLE sales_invoices ADD CONSTRAINT sales_invoices_status_chk CHECK (status IN ('open','void'))`);
  await knex.raw(`ALTER TABLE sales_invoices ADD CONSTRAINT sales_invoices_total_chk CHECK (total_amount >= 0)`);
  await knex.raw(`ALTER TABLE sales_invoices ADD CONSTRAINT sales_invoices_due_chk CHECK (due_date >= invoice_date)`);

  await knex.schema.createTable('sales_invoice_lines', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable().references('id').inTable('businesses').onDelete('CASCADE');
    t.bigInteger('invoice_id').notNullable();
    t.bigInteger('material_id').nullable();
    t.string('description', 300).notNullable();
    t.specificType('qty', 'NUMERIC(14,3)').notNullable();
    t.specificType('rate', 'NUMERIC(14,2)').notNullable();
    t.specificType('amount', 'NUMERIC(14,2)').notNullable();
    t.foreign(['business_id', 'invoice_id']).references(['business_id', 'id']).inTable('sales_invoices').onDelete('CASCADE');
    t.foreign(['business_id', 'material_id']).references(['business_id', 'id']).inTable('materials');
    t.index(['business_id', 'invoice_id']);
  });
  await knex.raw(`ALTER TABLE sales_invoice_lines ADD CONSTRAINT sil_qty_chk CHECK (qty > 0)`);

  // ---- Cash in from customers ---------------------------------------------
  await knex.schema.createTable('payments_received', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable().references('id').inTable('businesses').onDelete('CASCADE');
    t.bigInteger('customer_id').notNullable();
    t.specificType('amount', 'NUMERIC(14,2)').notNullable();
    t.date('received_date').notNullable();
    t.string('method', 30).notNullable().defaultTo('bank_transfer');
    t.string('reference', 100).nullable();
    t.timestamps(true, true);
    t.foreign(['business_id', 'customer_id']).references(['business_id', 'id']).inTable('customers');
    t.unique(['business_id', 'customer_id', 'id']);
    t.index(['business_id', 'received_date']);
  });
  await knex.raw(`ALTER TABLE payments_received ADD CONSTRAINT pr_amount_chk CHECK (amount > 0)`);

  await knex.schema.createTable('payment_allocations', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable();
    t.bigInteger('customer_id').notNullable();
    t.bigInteger('payment_id').notNullable();
    t.bigInteger('invoice_id').notNullable();
    t.specificType('amount', 'NUMERIC(14,2)').notNullable();
    t.timestamps(true, true);
    t.foreign(['business_id']).references('id').inTable('businesses').onDelete('CASCADE');
    t.foreign(['business_id', 'customer_id', 'payment_id']).references(['business_id', 'customer_id', 'id']).inTable('payments_received').onDelete('CASCADE');
    t.foreign(['business_id', 'customer_id', 'invoice_id']).references(['business_id', 'customer_id', 'id']).inTable('sales_invoices');
    t.index(['business_id', 'invoice_id']);
    t.index(['business_id', 'payment_id']);
  });
  await knex.raw(`ALTER TABLE payment_allocations ADD CONSTRAINT pa_amount_chk CHECK (amount > 0)`);

  // ---- Purchases (payables) -----------------------------------------------
  await knex.schema.createTable('purchase_bills', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable().references('id').inTable('businesses').onDelete('CASCADE');
    t.bigInteger('supplier_id').notNullable();
    t.string('bill_number', 50).notNullable();
    t.date('bill_date').notNullable();
    t.date('due_date').notNullable();
    t.specificType('total_amount', 'NUMERIC(14,2)').notNullable().defaultTo(0);
    t.string('status', 20).notNullable().defaultTo('open');
    t.text('notes').nullable();
    t.timestamps(true, true);
    t.foreign(['business_id', 'supplier_id']).references(['business_id', 'id']).inTable('suppliers');
    t.unique(['business_id', 'id']);
    t.unique(['business_id', 'bill_number', 'supplier_id']);
    t.unique(['business_id', 'supplier_id', 'id']);
    t.index(['business_id', 'due_date']);
  });
  await knex.raw(`ALTER TABLE purchase_bills ADD CONSTRAINT pb_status_chk CHECK (status IN ('open','void'))`);
  await knex.raw(`ALTER TABLE purchase_bills ADD CONSTRAINT pb_total_chk CHECK (total_amount >= 0)`);
  await knex.raw(`ALTER TABLE purchase_bills ADD CONSTRAINT pb_due_chk CHECK (due_date >= bill_date)`);

  await knex.schema.createTable('purchase_bill_lines', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable().references('id').inTable('businesses').onDelete('CASCADE');
    t.bigInteger('bill_id').notNullable();
    t.bigInteger('material_id').nullable();
    t.string('description', 300).notNullable();
    t.specificType('qty', 'NUMERIC(14,3)').notNullable();
    t.specificType('rate', 'NUMERIC(14,2)').notNullable();
    t.specificType('amount', 'NUMERIC(14,2)').notNullable();
    t.foreign(['business_id', 'bill_id']).references(['business_id', 'id']).inTable('purchase_bills').onDelete('CASCADE');
    t.foreign(['business_id', 'material_id']).references(['business_id', 'id']).inTable('materials');
    t.index(['business_id', 'bill_id']);
  });
  await knex.raw(`ALTER TABLE purchase_bill_lines ADD CONSTRAINT pbl_qty_chk CHECK (qty > 0)`);

  // ---- Cash out to suppliers ----------------------------------------------
  await knex.schema.createTable('payments_made', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable().references('id').inTable('businesses').onDelete('CASCADE');
    t.bigInteger('supplier_id').notNullable();
    t.specificType('amount', 'NUMERIC(14,2)').notNullable();
    t.date('paid_date').notNullable();
    t.string('method', 30).notNullable().defaultTo('bank_transfer');
    t.string('reference', 100).nullable();
    t.timestamps(true, true);
    t.foreign(['business_id', 'supplier_id']).references(['business_id', 'id']).inTable('suppliers');
    t.unique(['business_id', 'supplier_id', 'id']);
    t.index(['business_id', 'paid_date']);
  });
  await knex.raw(`ALTER TABLE payments_made ADD CONSTRAINT pm_amount_chk CHECK (amount > 0)`);

  await knex.schema.createTable('bill_allocations', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable();
    t.bigInteger('supplier_id').notNullable();
    t.bigInteger('payment_id').notNullable();
    t.bigInteger('bill_id').notNullable();
    t.specificType('amount', 'NUMERIC(14,2)').notNullable();
    t.timestamps(true, true);
    t.foreign(['business_id']).references('id').inTable('businesses').onDelete('CASCADE');
    t.foreign(['business_id', 'supplier_id', 'payment_id']).references(['business_id', 'supplier_id', 'id']).inTable('payments_made').onDelete('CASCADE');
    t.foreign(['business_id', 'supplier_id', 'bill_id']).references(['business_id', 'supplier_id', 'id']).inTable('purchase_bills');
    t.index(['business_id', 'bill_id']);
    t.index(['business_id', 'payment_id']);
  });
  await knex.raw(`ALTER TABLE bill_allocations ADD CONSTRAINT ba_amount_chk CHECK (amount > 0)`);

  // ---- Operating expenses --------------------------------------------------
  // Recorded as incurred and treated as paid on expense_date (no separate payable).
  await knex.schema.createTable('expenses', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable().references('id').inTable('businesses').onDelete('CASCADE');
    t.bigInteger('category_id').notNullable();
    t.specificType('amount', 'NUMERIC(14,2)').notNullable();
    t.date('expense_date').notNullable();
    t.string('vendor', 200).nullable();
    t.text('description').nullable();
    t.boolean('is_flagged').notNullable().defaultTo(false); // set by anomaly detection in Phase 6
    t.timestamps(true, true);
    t.foreign(['business_id', 'category_id']).references(['business_id', 'id']).inTable('expense_categories');
    t.index(['business_id', 'expense_date']);
  });
  await knex.raw(`ALTER TABLE expenses ADD CONSTRAINT exp_amount_chk CHECK (amount > 0)`);
};

exports.down = async function (knex) {
  for (const table of [
    'expenses', 'bill_allocations', 'payments_made', 'purchase_bill_lines', 'purchase_bills',
    'payment_allocations', 'payments_received', 'sales_invoice_lines', 'sales_invoices',
    'expense_categories', 'supplier_materials', 'materials', 'suppliers', 'customers',
  ]) {
    await knex.schema.dropTableIfExists(table);
  }
};
