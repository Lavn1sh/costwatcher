import { MigrationBuilder, ColumnDefinitions } from 'node-pg-migrate';

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  // Add tags to usage_events
  pgm.addColumn('usage_events', {
    tags: { type: 'jsonb', default: '{}' }
  });

  // Create a new rollup table specifically for tags
  pgm.createTable('daily_tag_cost', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', notNull: true, references: 'organizations(id)', onDelete: 'CASCADE' },
    team_id: { type: 'uuid', notNull: true, references: 'teams(id)', onDelete: 'CASCADE' },
    provider_id: { type: 'uuid', notNull: true, references: 'providers(id)', onDelete: 'CASCADE' },
    model: { type: 'varchar(255)', notNull: true },
    date: { type: 'date', notNull: true },
    tag_key: { type: 'varchar(255)', notNull: true },
    tag_value: { type: 'varchar(255)', notNull: true },
    total_cost: { type: 'numeric(12, 6)', notNull: true, default: 0 },
    total_input_units: { type: 'bigint', notNull: true, default: 0 },
    total_output_units: { type: 'bigint', notNull: true, default: 0 },
    request_count: { type: 'integer', notNull: true, default: 0 },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Unique constraint for upserts
  pgm.addConstraint('daily_tag_cost', 'daily_tag_cost_unique', {
    unique: ['team_id', 'provider_id', 'model', 'date', 'tag_key', 'tag_value']
  });

  pgm.createIndex('daily_tag_cost', ['org_id', 'date']);
  pgm.createIndex('daily_tag_cost', ['org_id', 'tag_key', 'tag_value']);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('daily_tag_cost');
  pgm.dropColumn('usage_events', 'tags');
}
