import { MigrationBuilder, ColumnDefinitions } from 'node-pg-migrate';

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  // Organizations
  pgm.createTable('organizations', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    name: { type: 'varchar(255)', notNull: true },
    slug: { type: 'varchar(100)', notNull: true, unique: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Users
  pgm.createTable('users', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', notNull: true, references: 'organizations(id)', onDelete: 'CASCADE' },
    email: { type: 'varchar(255)', notNull: true, unique: true },
    password_hash: { type: 'varchar(255)', notNull: true },
    role: { type: 'varchar(50)', notNull: true },
    name: { type: 'varchar(255)', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  
  // Teams
  pgm.createTable('teams', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', notNull: true, references: 'organizations(id)', onDelete: 'CASCADE' },
    name: { type: 'varchar(255)', notNull: true },
    slug: { type: 'varchar(100)', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('teams', 'teams_org_slug_unique', { unique: ['org_id', 'slug'] });

  // Team Members
  pgm.createTable('team_members', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    team_id: { type: 'uuid', notNull: true, references: 'teams(id)', onDelete: 'CASCADE' },
    user_id: { type: 'uuid', notNull: true, references: 'users(id)', onDelete: 'CASCADE' },
    role: { type: 'varchar(50)', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('team_members', 'team_members_unique', { unique: ['team_id', 'user_id'] });

  // Projects
  pgm.createTable('projects', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    team_id: { type: 'uuid', notNull: true, references: 'teams(id)', onDelete: 'CASCADE' },
    name: { type: 'varchar(255)', notNull: true },
    slug: { type: 'varchar(100)', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('projects', 'projects_team_slug_unique', { unique: ['team_id', 'slug'] });

  // API Keys
  pgm.createTable('api_keys', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    team_id: { type: 'uuid', notNull: true, references: 'teams(id)', onDelete: 'CASCADE' },
    project_id: { type: 'uuid', references: 'projects(id)', onDelete: 'CASCADE' },
    key_hash: { type: 'varchar(255)', notNull: true, unique: true },
    key_prefix: { type: 'varchar(12)', notNull: true },
    label: { type: 'varchar(255)' },
    is_active: { type: 'boolean', notNull: true, default: true },
    last_used_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    revoked_at: { type: 'timestamptz' },
  });
  pgm.createIndex('api_keys', 'key_hash');

  // Providers
  pgm.createTable('providers', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    name: { type: 'varchar(100)', notNull: true, unique: true },
    display_name: { type: 'varchar(255)', notNull: true },
    base_url: { type: 'varchar(500)', notNull: true },
    is_active: { type: 'boolean', notNull: true, default: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Pricing Rules
  pgm.createTable('pricing_rules', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    provider_id: { type: 'uuid', notNull: true, references: 'providers(id)', onDelete: 'CASCADE' },
    model: { type: 'varchar(255)', notNull: true },
    unit_type: { type: 'varchar(50)', notNull: true },
    input_price_per_unit: { type: 'numeric(20, 12)', notNull: true },
    output_price_per_unit: { type: 'numeric(20, 12)', notNull: true },
    effective_from: { type: 'date', notNull: true },
    effective_to: { type: 'date' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('pricing_rules', ['provider_id', 'model', 'effective_from']);

  // Usage Events
  pgm.createTable('usage_events', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', notNull: true, references: 'organizations(id)', onDelete: 'CASCADE' },
    team_id: { type: 'uuid', notNull: true, references: 'teams(id)', onDelete: 'CASCADE' },
    project_id: { type: 'uuid', references: 'projects(id)', onDelete: 'CASCADE' },
    api_key_id: { type: 'uuid', notNull: true, references: 'api_keys(id)', onDelete: 'CASCADE' },
    provider_id: { type: 'uuid', notNull: true, references: 'providers(id)', onDelete: 'CASCADE' },
    model: { type: 'varchar(255)' },
    endpoint: { type: 'varchar(500)', notNull: true },
    input_units: { type: 'integer', notNull: true, default: 0 },
    output_units: { type: 'integer', notNull: true, default: 0 },
    status_code: { type: 'smallint', notNull: true },
    latency_ms: { type: 'integer', notNull: true },
    provider_request_id: { type: 'varchar(255)' },
    metadata: { type: 'jsonb', default: '{}' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('usage_events', ['org_id', 'created_at']);
  pgm.createIndex('usage_events', ['team_id', 'created_at']);
  pgm.createIndex('usage_events', 'provider_request_id', { unique: true, where: 'provider_request_id IS NOT NULL' });

  // Cost Records
  pgm.createTable('cost_records', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    usage_event_id: { type: 'uuid', notNull: true, unique: true, references: 'usage_events(id)', onDelete: 'CASCADE' },
    pricing_rule_id: { type: 'uuid', notNull: true, references: 'pricing_rules(id)', onDelete: 'CASCADE' },
    input_cost: { type: 'numeric(12, 6)', notNull: true },
    output_cost: { type: 'numeric(12, 6)', notNull: true },
    total_cost: { type: 'numeric(12, 6)', notNull: true },
    currency: { type: 'varchar(3)', notNull: true, default: 'USD' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Daily Team Cost Rollup
  pgm.createTable('daily_team_cost', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', notNull: true, references: 'organizations(id)', onDelete: 'CASCADE' },
    team_id: { type: 'uuid', notNull: true, references: 'teams(id)', onDelete: 'CASCADE' },
    provider_id: { type: 'uuid', notNull: true, references: 'providers(id)', onDelete: 'CASCADE' },
    model: { type: 'varchar(255)', notNull: true },
    date: { type: 'date', notNull: true },
    total_cost: { type: 'numeric(12, 6)', notNull: true, default: 0 },
    total_input_units: { type: 'bigint', notNull: true, default: 0 },
    total_output_units: { type: 'bigint', notNull: true, default: 0 },
    request_count: { type: 'integer', notNull: true, default: 0 },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('daily_team_cost', 'daily_team_cost_unique', { unique: ['team_id', 'provider_id', 'model', 'date'] });
  pgm.createIndex('daily_team_cost', ['org_id', 'date']);

  // Budgets
  pgm.createTable('budgets', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    team_id: { type: 'uuid', notNull: true, references: 'teams(id)', onDelete: 'CASCADE' },
    month: { type: 'date', notNull: true },
    amount: { type: 'numeric(12, 2)', notNull: true },
    alert_threshold_pct: { type: 'integer', notNull: true, default: 80 },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('budgets', 'budgets_team_month_unique', { unique: ['team_id', 'month'] });

  // Alerts
  pgm.createTable('alerts', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', notNull: true, references: 'organizations(id)', onDelete: 'CASCADE' },
    team_id: { type: 'uuid', notNull: true, references: 'teams(id)', onDelete: 'CASCADE' },
    type: { type: 'varchar(50)', notNull: true },
    severity: { type: 'varchar(20)', notNull: true },
    status: { type: 'varchar(20)', notNull: true, default: 'open' },
    title: { type: 'varchar(500)', notNull: true },
    details: { type: 'jsonb', notNull: true },
    notified_at: { type: 'timestamptz' },
    acknowledged_at: { type: 'timestamptz' },
    resolved_at: { type: 'timestamptz' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('alerts', ['org_id', 'status', 'created_at']);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('alerts');
  pgm.dropTable('budgets');
  pgm.dropTable('daily_team_cost');
  pgm.dropTable('cost_records');
  pgm.dropTable('usage_events');
  pgm.dropTable('pricing_rules');
  pgm.dropTable('providers');
  pgm.dropTable('api_keys');
  pgm.dropTable('projects');
  pgm.dropTable('team_members');
  pgm.dropTable('teams');
  pgm.dropTable('users');
  pgm.dropTable('organizations');
}
