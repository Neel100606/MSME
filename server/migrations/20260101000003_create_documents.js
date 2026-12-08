/** Phase 4: uploaded financial documents, linked to one business record. */
exports.up = async function (knex) {
  await knex.schema.createTable('documents', (t) => {
    t.bigIncrements('id').primary();
    t.bigInteger('business_id').notNullable().references('id').inTable('businesses').onDelete('CASCADE');
    t.string('entity_type', 30).notNullable();
    t.bigInteger('entity_id').notNullable();
    t.string('storage_key', 255).notNullable().unique(); // server-generated, never user input
    t.string('original_name', 255).notNullable();
    t.string('mime_type', 50).notNullable();
    t.integer('size_bytes').notNullable();
    t.string('sha256', 64).notNullable();
    t.timestamps(true, true);
    t.index(['business_id', 'entity_type', 'entity_id']);
  });
  await knex.raw(`ALTER TABLE documents ADD CONSTRAINT documents_entity_chk
    CHECK (entity_type IN ('customer','supplier','invoice','bill','receipt','supplier_payment','expense'))`);
  await knex.raw(`ALTER TABLE documents ADD CONSTRAINT documents_size_chk CHECK (size_bytes > 0)`);
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('documents');
};
