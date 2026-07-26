import { MigrationBuilder, ColumnDefinitions } from 'node-pg-migrate';

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable('provider_keys', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', notNull: true, references: 'organizations(id)', onDelete: 'CASCADE' },
    team_id: { type: 'uuid', references: 'teams(id)', onDelete: 'CASCADE' }, // Optional, allows team-specific keys
    provider: { type: 'varchar(50)', notNull: true },
    encrypted_key: { type: 'text', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // An org/team can only have one key per provider (for now)
  // We use a partial index or just let them have multiple but we'll enforce 1 active in logic,
  // Actually, let's just make it unique per org/team/provider. 
  // If team_id is null, we can't easily unique constraint in Postgres without a coalesce, 
  // but we can create a unique index for org_id, provider where team_id is null, 
  // and another for org_id, team_id, provider where team_id is not null.
  
  pgm.createIndex('provider_keys', ['org_id', 'provider'], {
    name: 'provider_keys_org_provider_unique',
    unique: true,
    where: 'team_id IS NULL'
  });

  pgm.createIndex('provider_keys', ['org_id', 'team_id', 'provider'], {
    name: 'provider_keys_org_team_provider_unique',
    unique: true,
    where: 'team_id IS NOT NULL'
  });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropIndex('provider_keys', ['org_id', 'team_id', 'provider'], { name: 'provider_keys_org_team_provider_unique' });
  pgm.dropIndex('provider_keys', ['org_id', 'provider'], { name: 'provider_keys_org_provider_unique' });
  pgm.dropTable('provider_keys');
}
