import { db } from '../db/client';
import { ResolvedKey } from '../proxy/keyResolver';
import { parseOpenAIResponse } from '../proxy/providers/openai';
import { parseAnthropicResponse } from '../proxy/providers/anthropic';
import { PricingService } from '../pricing/pricingService';
import { CostCalculator } from '../pricing/costCalculator';

export interface IngestionEvent {
  resolvedKey: ResolvedKey;
  providerName: string;
  endpoint: string;
  responseBody: any;
  statusCode: number;
  latencyMs: number;
  endUserId?: string | null;
  tags?: Record<string, string>;
  isCacheHit?: boolean;
}

export class IngestionService {
  constructor(
    private pricingService: PricingService,
    private costCalculator: CostCalculator
  ) {}

  async processEvent(event: IngestionEvent) {
    const { resolvedKey, providerName, endpoint, responseBody, statusCode, latencyMs, endUserId, tags = {}, isCacheHit = false } = event;

    // Fast-path out if no team
    if (!resolvedKey.team_id) {
      console.warn('Skipping ingestion: no team assigned to key.');
      return;
    }

    // Parse provider metadata
    let metadata = { inputTokens: 0, outputTokens: 0, model: 'unknown' };
    if (providerName === 'openai') {
      metadata = parseOpenAIResponse(responseBody);
    } else if (providerName === 'anthropic') {
      metadata = parseAnthropicResponse(responseBody);
    }

    // Get pricing rule
    const rule = await this.pricingService.getActiveRule(providerName, metadata.model);
    
    let inputCost = 0;
    let outputCost = 0;
    let totalCost = 0;
    let pricingRuleId = null;

    if (rule && !isCacheHit) {
      pricingRuleId = rule.id;
      const cost = this.costCalculator.calculate(metadata.inputTokens, metadata.outputTokens, rule);
      inputCost = cost.inputCost;
      outputCost = cost.outputCost;
      totalCost = cost.totalCost;
    } else if (rule && isCacheHit) {
      // It's a cache hit. We have tokens, but cost is exactly 0.
      pricingRuleId = rule.id;
    }

    const client = await db.getClient();
    try {
      await client.query('BEGIN');

      // 1. Insert Usage Event
      const usageRes = await client.query(`
        INSERT INTO usage_events (
          org_id, team_id, project_id, api_key_id, provider_id, 
          model, endpoint, input_units, output_units, status_code, latency_ms, end_user_id, tags
        )
        SELECT $1, $2, $3, $4, id, $5, $6, $7, $8, $9, $10, $12, $13
        FROM providers WHERE name = $11
        RETURNING id, provider_id
      `, [
        resolvedKey.org_id, resolvedKey.team_id, resolvedKey.project_id, resolvedKey.id,
        metadata.model, endpoint, metadata.inputTokens, metadata.outputTokens, 
        statusCode, latencyMs, providerName, endUserId || null, JSON.stringify(tags)
      ]);

      const usageEventId = usageRes.rows[0].id;
      const providerId = usageRes.rows[0].provider_id;

      // 2. Insert Cost Record (if pricing rule exists)
      if (pricingRuleId) {
        await client.query(`
          INSERT INTO cost_records (usage_event_id, pricing_rule_id, input_cost, output_cost, total_cost)
          VALUES ($1, $2, $3, $4, $5)
        `, [usageEventId, pricingRuleId, inputCost, outputCost, totalCost]);
      }

      // 3. Update Rollup (Upsert)
      const date = new Date().toISOString().split('T')[0];
      const cacheHitCount = isCacheHit ? 1 : 0;
      await client.query(`
        INSERT INTO daily_team_cost (
          org_id, team_id, provider_id, model, date, 
          total_cost, total_input_units, total_output_units, request_count, cache_hits
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, $9)
        ON CONFLICT (team_id, provider_id, model, date)
        DO UPDATE SET
          total_cost = daily_team_cost.total_cost + EXCLUDED.total_cost,
          total_input_units = daily_team_cost.total_input_units + EXCLUDED.total_input_units,
          total_output_units = daily_team_cost.total_output_units + EXCLUDED.total_output_units,
          request_count = daily_team_cost.request_count + 1,
          cache_hits = daily_team_cost.cache_hits + EXCLUDED.cache_hits,
          updated_at = now()
      `, [
        resolvedKey.org_id, resolvedKey.team_id, providerId, metadata.model, date,
        totalCost, metadata.inputTokens, metadata.outputTokens, cacheHitCount
      ]);

      // 4. Update User Rollup (if endUserId provided)
      if (endUserId) {
        await client.query(`
          INSERT INTO daily_user_cost (
            org_id, team_id, end_user_id, date, 
            total_cost, total_input_units, total_output_units, request_count
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, 1)
          ON CONFLICT (team_id, end_user_id, date)
          DO UPDATE SET
            total_cost = daily_user_cost.total_cost + EXCLUDED.total_cost,
            total_input_units = daily_user_cost.total_input_units + EXCLUDED.total_input_units,
            total_output_units = daily_user_cost.total_output_units + EXCLUDED.total_output_units,
            request_count = daily_user_cost.request_count + 1,
            updated_at = now()
        `, [
          resolvedKey.org_id, resolvedKey.team_id, endUserId, date,
          totalCost, metadata.inputTokens, metadata.outputTokens
        ]);
      }

      // 5. Update Tag Rollup
      for (const [tagKey, tagValue] of Object.entries(tags)) {
        await client.query(`
          INSERT INTO daily_tag_cost (
            org_id, team_id, provider_id, model, date, tag_key, tag_value,
            total_cost, total_input_units, total_output_units, request_count
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1)
          ON CONFLICT (team_id, provider_id, model, date, tag_key, tag_value)
          DO UPDATE SET
            total_cost = daily_tag_cost.total_cost + EXCLUDED.total_cost,
            total_input_units = daily_tag_cost.total_input_units + EXCLUDED.total_input_units,
            total_output_units = daily_tag_cost.total_output_units + EXCLUDED.total_output_units,
            request_count = daily_tag_cost.request_count + 1,
            updated_at = now()
        `, [
          resolvedKey.org_id, resolvedKey.team_id, providerId, metadata.model, date, tagKey, tagValue,
          totalCost, metadata.inputTokens, metadata.outputTokens
        ]);
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('Failed to ingest event:', err);
    } finally {
      client.release();
    }
  }
}
