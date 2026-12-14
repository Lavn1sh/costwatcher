import { MigrationBuilder } from 'node-pg-migrate';

const CACHED_INPUT_PRICING_UPDATES: { provider: string; model: string; cachedInputPerMillion: number }[] = [
  // OpenAI (50% discount on cached input)
  { provider: 'openai', model: 'gpt-4o', cachedInputPerMillion: 1.25 },
  { provider: 'openai', model: 'gpt-4o-mini', cachedInputPerMillion: 0.075 },
  { provider: 'openai', model: 'o1', cachedInputPerMillion: 7.5 },
  { provider: 'openai', model: 'o3-mini', cachedInputPerMillion: 0.55 },
  // Anthropic (90% discount on cache reads)
  { provider: 'anthropic', model: 'claude-3-7-sonnet', cachedInputPerMillion: 0.3 },
  { provider: 'anthropic', model: 'claude-3-5-sonnet', cachedInputPerMillion: 0.3 },
  { provider: 'anthropic', model: 'claude-3-5-haiku', cachedInputPerMillion: 0.08 },
  { provider: 'anthropic', model: 'claude-3-opus', cachedInputPerMillion: 1.5 },
  // Gemini (75% discount on cached input)
  { provider: 'gemini', model: 'gemini-2.5-pro', cachedInputPerMillion: 0.3125 },
  { provider: 'gemini', model: 'gemini-2.5-flash', cachedInputPerMillion: 0.0375 },
  { provider: 'gemini', model: 'gemini-2.0-flash', cachedInputPerMillion: 0.025 },
];

export async function up(pgm: MigrationBuilder): Promise<void> {
  // 1. Recurring monthly budgets
  pgm.sql(`
    ALTER TABLE budgets
    ADD COLUMN IF NOT EXISTS recurring BOOLEAN NOT NULL DEFAULT true
  `);

  // 2. Modern LLM token accounting (cached input & reasoning tokens)
  pgm.sql(`
    ALTER TABLE pricing_rules
    ADD COLUMN IF NOT EXISTS cached_input_price_per_unit NUMERIC(20, 12) NOT NULL DEFAULT 0
  `);

  pgm.sql(`
    ALTER TABLE usage_events
    ADD COLUMN IF NOT EXISTS cached_input_units INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS reasoning_units INTEGER NOT NULL DEFAULT 0
  `);

  pgm.sql(`
    ALTER TABLE cost_records
    ADD COLUMN IF NOT EXISTS cached_input_cost NUMERIC(12, 6) NOT NULL DEFAULT 0
  `);

  // 3. Per-key guardrails (expiration, model allowlist, per-key RPM limit)
  pgm.sql(`
    ALTER TABLE api_keys
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS allowed_models TEXT[],
    ADD COLUMN IF NOT EXISTS rate_limit_rpm INTEGER
  `);

  // 4. Custom base URL support on provider_keys (Azure OpenAI, vLLM, Ollama, self-hosted)
  pgm.sql(`
    ALTER TABLE provider_keys
    ADD COLUMN IF NOT EXISTS custom_base_url VARCHAR(500)
  `);

  // 5. Additional OpenAI-compatible providers
  pgm.sql(`
    INSERT INTO providers (name, display_name, base_url)
    VALUES
      ('openrouter', 'OpenRouter', 'https://openrouter.ai/api'),
      ('together', 'Together AI', 'https://api.together.xyz'),
      ('deepseek', 'DeepSeek', 'https://api.deepseek.com'),
      ('custom', 'Custom OpenAI-Compatible', 'https://api.openai.com')
    ON CONFLICT (name) DO NOTHING
  `);

  // 6. Seed default cached-input pricing for existing active rules
  for (const item of CACHED_INPUT_PRICING_UPDATES) {
    const perToken = (item.cachedInputPerMillion / 1_000_000).toFixed(12);
    pgm.sql(`
      UPDATE pricing_rules pr
      SET cached_input_price_per_unit = ${perToken}
      FROM providers p
      WHERE pr.provider_id = p.id
        AND p.name = '${item.provider}'
        AND pr.model = '${item.model}'
        AND pr.effective_to IS NULL
        AND pr.cached_input_price_per_unit = 0
    `);
  }

  // Seed default DeepSeek pricing
  pgm.sql(`
    INSERT INTO pricing_rules (provider_id, model, unit_type, input_price_per_unit, output_price_per_unit, cached_input_price_per_unit, effective_from)
    SELECT p.id, 'deepseek-chat', 'token', 0.000000270000, 0.000001100000, 0.000000070000, '2024-01-01'
    FROM providers p
    WHERE p.name = 'deepseek'
      AND NOT EXISTS (SELECT 1 FROM pricing_rules pr WHERE pr.provider_id = p.id AND pr.model = 'deepseek-chat' AND pr.effective_to IS NULL)
  `);
  pgm.sql(`
    INSERT INTO pricing_rules (provider_id, model, unit_type, input_price_per_unit, output_price_per_unit, cached_input_price_per_unit, effective_from)
    SELECT p.id, 'deepseek-reasoner', 'token', 0.000000550000, 0.000002190000, 0.000000140000, '2024-01-01'
    FROM providers p
    WHERE p.name = 'deepseek'
      AND NOT EXISTS (SELECT 1 FROM pricing_rules pr WHERE pr.provider_id = p.id AND pr.model = 'deepseek-reasoner' AND pr.effective_to IS NULL)
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql('ALTER TABLE provider_keys DROP COLUMN IF EXISTS custom_base_url');
  pgm.sql('ALTER TABLE api_keys DROP COLUMN IF EXISTS expires_at, DROP COLUMN IF EXISTS allowed_models, DROP COLUMN IF EXISTS rate_limit_rpm');
  pgm.sql('ALTER TABLE cost_records DROP COLUMN IF EXISTS cached_input_cost');
  pgm.sql('ALTER TABLE usage_events DROP COLUMN IF EXISTS cached_input_units, DROP COLUMN IF EXISTS reasoning_units');
  pgm.sql('ALTER TABLE pricing_rules DROP COLUMN IF EXISTS cached_input_price_per_unit');
  pgm.sql('ALTER TABLE budgets DROP COLUMN IF EXISTS recurring');
}
