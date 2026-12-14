import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  // 1. Add missing end_user_id column to usage_events (previously only in an ad-hoc script)
  pgm.sql(`
    ALTER TABLE usage_events
    ADD COLUMN IF NOT EXISTS end_user_id VARCHAR(255)
  `);

  // 2. Fix contradictory NOT NULL + ON DELETE SET NULL on audit_logs.actor_id
  pgm.sql(`
    ALTER TABLE audit_logs
    ALTER COLUMN actor_id DROP NOT NULL
  `);

  // 3. Ensure core supported providers exist on fresh deployments
  pgm.sql(`
    INSERT INTO providers (name, display_name, base_url)
    VALUES
      ('openai', 'OpenAI', 'https://api.openai.com'),
      ('anthropic', 'Anthropic', 'https://api.anthropic.com'),
      ('gemini', 'Google Gemini', 'https://generativelanguage.googleapis.com'),
      ('groq', 'Groq', 'https://api.groq.com')
    ON CONFLICT (name) DO NOTHING
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    ALTER TABLE usage_events
    DROP COLUMN IF EXISTS end_user_id
  `);
}
