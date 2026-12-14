import { db } from '../db/client';
import { PricingRule } from '../shared/types';

export class PricingService {
  /**
   * Get the active pricing rule for a given provider, model, and date.
   * Falls back to longest prefix match for dated model snapshots (e.g. gpt-4o-2024-08-06 -> gpt-4o).
   */
  async getActiveRule(providerName: string, model: string, targetDate: Date = new Date()): Promise<PricingRule | null> {
    const result = await db.query(`
      SELECT pr.* 
      FROM pricing_rules pr
      JOIN providers p ON pr.provider_id = p.id
      WHERE p.name = $1 
        AND (pr.model = $2 OR $2 LIKE pr.model || '-%')
        AND pr.effective_from <= $3
        AND (pr.effective_to IS NULL OR pr.effective_to > $3)
      ORDER BY (pr.model = $2) DESC, length(pr.model) DESC, pr.effective_from DESC
      LIMIT 1
    `, [providerName, model, targetDate]);

    return result.rows[0] || null;
  }

  /**
   * Create a new pricing rule
   */
  async createRule(rule: Omit<PricingRule, 'id' | 'created_at'>): Promise<PricingRule> {
    const result = await db.query(`
      INSERT INTO pricing_rules (provider_id, model, unit_type, input_price_per_unit, output_price_per_unit, effective_from, effective_to)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `, [rule.provider_id, rule.model, rule.unit_type, rule.input_price_per_unit, rule.output_price_per_unit, rule.effective_from, rule.effective_to]);

    return result.rows[0];
  }
}
