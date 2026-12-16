import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  // High-scale multi-tenant composite indexes for time-range dashboard & alert queries
  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_usage_events_org_created_at
    ON usage_events(org_id, created_at DESC)
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_daily_team_cost_org_date
    ON daily_team_cost(org_id, date DESC)
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_daily_tag_cost_org_date
    ON daily_tag_cost(org_id, date DESC)
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_alerts_org_status_created_at
    ON alerts(org_id, status, created_at DESC)
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('DROP INDEX IF EXISTS idx_alerts_org_status_created_at');
  pgm.sql('DROP INDEX IF EXISTS idx_daily_tag_cost_org_date');
  pgm.sql('DROP INDEX IF EXISTS idx_daily_team_cost_org_date');
  pgm.sql('DROP INDEX IF EXISTS idx_usage_events_org_created_at');
}
