/**
 * Foundation tables: users and businesses.
 * Every later business-owned table will carry business_id and use
 * composite foreign keys (business_id, <parent_id>) so the database itself
 * rejects cross-tenant links.
 */
exports.up = async function (knex) {
  await knex.schema.createTable('users', (t) => {
    t.bigIncrements('id').primary();
    t.string('email', 255).notNullable().unique();
    t.string('password_hash', 100).notNullable();
    t.string('full_name', 150).notNullable();
    t.timestamps(true, true);
  });

  await knex.schema.createTable('businesses', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('owner_user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.string('name', 200).notNullable();
    t.string('gstin', 15).nullable();
    t.text('address').nullable();
    t.string('business_type', 100).nullable();
    t.specificType('opening_cash_balance', 'NUMERIC(14,2)').notNullable().defaultTo(0);
    t.timestamps(true, true);
    t.index(['owner_user_id']);
  });

  await knex.raw(`
    ALTER TABLE businesses
    ADD CONSTRAINT businesses_gstin_format
    CHECK (gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$')
  `);
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('businesses');
  await knex.schema.dropTableIfExists('users');
};
