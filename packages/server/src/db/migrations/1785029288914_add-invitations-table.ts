import { MigrationBuilder, ColumnDefinitions } from 'node-pg-migrate';

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable('invitations', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    org_id: { type: 'uuid', notNull: true, references: 'organizations(id)', onDelete: 'CASCADE' },
    email: { type: 'varchar(255)', notNull: true },
    role: { type: 'varchar(50)', notNull: true },
    team_id: { type: 'uuid', references: 'teams(id)', onDelete: 'CASCADE' }, // optional, if inviting directly to a team
    token: { type: 'varchar(255)', notNull: true, unique: true },
    status: { type: 'varchar(50)', notNull: true, default: 'pending' }, // pending, accepted, expired
    expires_at: { type: 'timestamptz', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // Ensure an email can only have one pending invite per org
  pgm.addConstraint('invitations', 'invitations_org_email_unique', { unique: ['org_id', 'email'] });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('invitations');
}
