import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder) {
  pgm.sql(`
    ALTER TABLE teams
    ADD COLUMN IF NOT EXISTS cache_enabled BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS cache_ttl_seconds INTEGER DEFAULT 3600
  `);

  pgm.sql(`
    ALTER TABLE daily_team_cost
    ADD COLUMN IF NOT EXISTS cache_hits INTEGER DEFAULT 0
  `);
}

export async function down(pgm: MigrationBuilder) {
  pgm.sql(`
    ALTER TABLE teams DROP COLUMN IF EXISTS cache_enabled, DROP COLUMN IF EXISTS cache_ttl_seconds
  `);
  pgm.sql(`
    ALTER TABLE daily_team_cost DROP COLUMN IF EXISTS cache_hits
  `);
}
