import { MigrationBuilder, ColumnDefinitions } from 'node-pg-migrate';

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  // Policies Table
  pgm.createTable('policies', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', notNull: true, references: 'organizations(id)', onDelete: 'CASCADE' },
    team_id: { type: 'uuid', references: 'teams(id)', onDelete: 'CASCADE' }, // NULL means org-wide policy
    name: { type: 'varchar(255)', notNull: true },
    condition_type: { type: 'varchar(50)', notNull: true }, // 'daily_spend_exceeds', 'budget_percentage_exceeds'
    condition_value: { type: 'jsonb', notNull: true }, // e.g. { "amount": 100 }
    severity: { type: 'varchar(20)', notNull: true, default: 'warning' }, // 'info', 'warning', 'critical'
    is_active: { type: 'boolean', notNull: true, default: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('policies', ['org_id']);

  // Notification Channels Table
  pgm.createTable('notification_channels', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', notNull: true, references: 'organizations(id)', onDelete: 'CASCADE' },
    team_id: { type: 'uuid', references: 'teams(id)', onDelete: 'CASCADE' },
    name: { type: 'varchar(255)', notNull: true },
    type: { type: 'varchar(50)', notNull: true }, // 'slack', 'webhook', 'email'
    config: { type: 'jsonb', notNull: true }, // e.g. { "url": "https://hooks.slack.com/..." }
    is_active: { type: 'boolean', notNull: true, default: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('notification_channels', ['org_id']);

  // Policy <-> Channel mapping
  pgm.createTable('policy_channels', {
    policy_id: { type: 'uuid', notNull: true, references: 'policies(id)', onDelete: 'CASCADE' },
    channel_id: { type: 'uuid', notNull: true, references: 'notification_channels(id)', onDelete: 'CASCADE' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('policy_channels', 'policy_channels_pkey', {
    primaryKey: ['policy_id', 'channel_id']
  });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('policy_channels');
  pgm.dropTable('notification_channels');
  pgm.dropTable('policies');
}
