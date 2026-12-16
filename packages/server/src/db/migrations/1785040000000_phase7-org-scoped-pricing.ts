import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  // Allow org-specific pricing overrides while keeping global default rows (org_id IS NULL)
  pgm.sql(`
    ALTER TABLE pricing_rules
    ADD COLUMN IF NOT EXISTS org_id UUID REFERENCES organizations(id) ON DELETE CASCADE
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_pricing_rules_org_provider_model
    ON pricing_rules(org_id, provider_id, model)
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('DROP INDEX IF EXISTS idx_pricing_rules_org_provider_model');
  pgm.sql('ALTER TABLE pricing_rules DROP COLUMN IF EXISTS org_id');
}
