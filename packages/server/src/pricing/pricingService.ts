import { db } from '../db/client';
import { PricingRule } from '../shared/types';

export class PricingService {
  /**
   * Get the active pricing rule for a given provider, model, date, and optional organization.
   * Organization-specific overrides (`org_id = $4`) take precedence over global defaults (`org_id IS NULL`).
   * Falls back to longest prefix match for dated model snapshots (e.g. gpt-4o-2024-08-06 -> gpt-4o).
   */
  async getActiveRule(
    providerName: string,
    model: string,
    targetDate: Date = new Date(),
    orgId?: string | null
  ): Promise<PricingRule | null> {
    if (orgId) {
      const result = await db.query(
        `
        SELECT pr.*
        FROM pricing_rules pr
        JOIN providers p ON pr.provider_id = p.id
        WHERE p.name = $1
          AND (pr.model = $2 OR $2 LIKE pr.model || '-%')
          AND pr.effective_from <= $3
          AND (pr.effective_to IS NULL OR pr.effective_to > $3)
          AND (pr.org_id = $4 OR pr.org_id IS NULL)
        ORDER BY (pr.org_id IS NOT NULL) DESC, (pr.model = $2) DESC, length(pr.model) DESC, pr.effective_from DESC
        LIMIT 1
      `,
        [providerName, model, targetDate, orgId]
      );

      return result.rows[0] || null;
    }

    const result = await db.query(
      `
      SELECT pr.*
      FROM pricing_rules pr
      JOIN providers p ON pr.provider_id = p.id
      WHERE p.name = $1
        AND (pr.model = $2 OR $2 LIKE pr.model || '-%')
        AND pr.effective_from <= $3
        AND (pr.effective_to IS NULL OR pr.effective_to > $3)
        AND pr.org_id IS NULL
      ORDER BY (pr.model = $2) DESC, length(pr.model) DESC, pr.effective_from DESC
      LIMIT 1
    `,
      [providerName, model, targetDate]
    );

    return result.rows[0] || null;
  }

  /**
   * Create a new pricing rule (scoped to `org_id` when provided, or global default if null).
   */
  async createRule(rule: Omit<PricingRule, 'id' | 'created_at'>): Promise<PricingRule> {
    const result = await db.query(
      `
      INSERT INTO pricing_rules (org_id, provider_id, model, unit_type, input_price_per_unit, output_price_per_unit, cached_input_price_per_unit, effective_from, effective_to)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `,
      [
        rule.org_id ?? null,
        rule.provider_id,
        rule.model,
        rule.unit_type,
        rule.input_price_per_unit,
        rule.output_price_per_unit,
        rule.cached_input_price_per_unit ?? 0,
        rule.effective_from,
        rule.effective_to,
      ]
    );

    return result.rows[0];
  }
}
