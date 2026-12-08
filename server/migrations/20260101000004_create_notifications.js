/** Phase 8: in-app notifications. dedupe_key makes each alert appear once per business. */
exports.up = async function (knex) {
  await knex.schema.createTable('notifications', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable().references('id').inTable('businesses').onDelete('CASCADE');
    t.string('type', 40).notNullable();
    t.string('title', 200).notNullable();
    t.text('message').notNullable();
    t.string('dedupe_key', 200).notNullable();
    t.timestamp('read_at', { useTz: true }).nullable();
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.unique(['business_id', 'dedupe_key']);
    t.index(['business_id', 'read_at']);
  });
  await knex.raw(`ALTER TABLE notifications ADD CONSTRAINT notifications_type_chk CHECK (type IN
    ('invoice_due_soon','invoice_overdue','bill_due_soon','cash_shortage','unusual_expense','monthly_summary'))`);
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('notifications');
};
