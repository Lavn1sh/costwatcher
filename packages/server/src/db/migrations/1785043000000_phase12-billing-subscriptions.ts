import { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    CREATE TABLE IF NOT EXISTS subscriptions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      org_id UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
      stripe_customer_id VARCHAR(128) UNIQUE,
      stripe_subscription_id VARCHAR(128) UNIQUE,
      plan_tier VARCHAR(32) NOT NULL DEFAULT 'free',
      status VARCHAR(32) NOT NULL DEFAULT 'active',
      monthly_request_limit BIGINT,
      max_teams INT,
      current_period_end TIMESTAMPTZ,
      grace_period_ends_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_subscriptions_plan_status
    ON subscriptions(plan_tier, status)
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('DROP TABLE IF EXISTS subscriptions');
}
