import { MigrationBuilder } from 'node-pg-migrate';

interface DefaultPricingSeed {
  provider: string;
  model: string;
  inputPerMillion: number;
  outputPerMillion: number;
}

const DEFAULT_PRICING_RULES: DefaultPricingSeed[] = [
  // OpenAI
  { provider: 'openai', model: 'gpt-4o', inputPerMillion: 2.5, outputPerMillion: 10.0 },
  { provider: 'openai', model: 'gpt-4o-mini', inputPerMillion: 0.15, outputPerMillion: 0.6 },
  { provider: 'openai', model: 'gpt-4-turbo', inputPerMillion: 10.0, outputPerMillion: 30.0 },
  { provider: 'openai', model: 'gpt-4', inputPerMillion: 30.0, outputPerMillion: 60.0 },
  { provider: 'openai', model: 'gpt-3.5-turbo', inputPerMillion: 0.5, outputPerMillion: 1.5 },
  { provider: 'openai', model: 'o1', inputPerMillion: 15.0, outputPerMillion: 60.0 },
  { provider: 'openai', model: 'o3-mini', inputPerMillion: 1.1, outputPerMillion: 4.4 },
  { provider: 'openai', model: 'text-embedding-3-small', inputPerMillion: 0.02, outputPerMillion: 0.0 },
  { provider: 'openai', model: 'text-embedding-3-large', inputPerMillion: 0.13, outputPerMillion: 0.0 },

  // Anthropic
  { provider: 'anthropic', model: 'claude-3-7-sonnet', inputPerMillion: 3.0, outputPerMillion: 15.0 },
  { provider: 'anthropic', model: 'claude-3-5-sonnet', inputPerMillion: 3.0, outputPerMillion: 15.0 },
  { provider: 'anthropic', model: 'claude-3-5-haiku', inputPerMillion: 0.8, outputPerMillion: 4.0 },
  { provider: 'anthropic', model: 'claude-3-opus', inputPerMillion: 15.0, outputPerMillion: 75.0 },

  // Google Gemini
  { provider: 'gemini', model: 'gemini-2.5-pro', inputPerMillion: 1.25, outputPerMillion: 10.0 },
  { provider: 'gemini', model: 'gemini-2.5-flash', inputPerMillion: 0.15, outputPerMillion: 0.6 },
  { provider: 'gemini', model: 'gemini-2.0-flash', inputPerMillion: 0.1, outputPerMillion: 0.4 },
  { provider: 'gemini', model: 'gemini-1.5-pro', inputPerMillion: 1.25, outputPerMillion: 5.0 },
  { provider: 'gemini', model: 'gemini-1.5-flash', inputPerMillion: 0.075, outputPerMillion: 0.3 },

  // Groq
  { provider: 'groq', model: 'llama-3.3-70b-versatile', inputPerMillion: 0.59, outputPerMillion: 0.79 },
  { provider: 'groq', model: 'llama-3.1-8b-instant', inputPerMillion: 0.05, outputPerMillion: 0.08 },
  { provider: 'groq', model: 'mixtral-8x7b-32768', inputPerMillion: 0.24, outputPerMillion: 0.24 },
];

export async function up(pgm: MigrationBuilder): Promise<void> {
  // 1. Add enforcement_mode to budgets ('alert' = soft warning header, 'block' = HTTP 429)
  pgm.sql(`
    ALTER TABLE budgets
    ADD COLUMN IF NOT EXISTS enforcement_mode VARCHAR(20) NOT NULL DEFAULT 'alert'
  `);

  // 2. Seed default pricing rules idempotently (skip models that already have an active rule)
  for (const rule of DEFAULT_PRICING_RULES) {
    const inputPerToken = (rule.inputPerMillion / 1_000_000).toFixed(12);
    const outputPerToken = (rule.outputPerMillion / 1_000_000).toFixed(12);
    pgm.sql(`
      INSERT INTO pricing_rules (provider_id, model, unit_type, input_price_per_unit, output_price_per_unit, effective_from)
      SELECT p.id, '${rule.model}', 'token', ${inputPerToken}, ${outputPerToken}, '2024-01-01'
      FROM providers p
      WHERE p.name = '${rule.provider}'
        AND NOT EXISTS (
          SELECT 1 FROM pricing_rules pr
          WHERE pr.provider_id = p.id
            AND pr.model = '${rule.model}'
            AND pr.effective_to IS NULL
        )
    `);
  }
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    ALTER TABLE budgets
    DROP COLUMN IF EXISTS enforcement_mode
  `);
}
