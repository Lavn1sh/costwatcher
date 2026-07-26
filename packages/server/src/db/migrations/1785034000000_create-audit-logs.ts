import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder) {
  pgm.sql(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      actor_id UUID NOT NULL REFERENCES users(id) ON DELETE SET NULL,
      action VARCHAR(255) NOT NULL,
      target_type VARCHAR(255) NOT NULL,
      target_id VARCHAR(255),
      metadata JSONB,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_audit_logs_org_id_created_at 
    ON audit_logs(org_id, created_at DESC)
  `);
}

export async function down(pgm: MigrationBuilder) {
  pgm.sql('DROP TABLE IF EXISTS audit_logs');
}
