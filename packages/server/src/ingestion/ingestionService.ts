import { db } from '../db/client';
import { ResolvedKey } from '../proxy/keyResolver';
import { parseOpenAIResponse } from '../proxy/providers/openai';
import { parseAnthropicResponse } from '../proxy/providers/anthropic';
import { PricingService } from '../pricing/pricingService';
import { CostCalculator } from '../pricing/costCalculator';
import { ProxyConfigCache } from '../proxy/proxyCache';
import { RealtimeService } from '../services/realtime.service';

export interface IngestionEvent {
  resolvedKey: ResolvedKey;
  providerName: string;
  endpoint: string;
  responseBody: any;
  requestModel?: string;
  providerRequestId?: string | null;
  statusCode: number;
  latencyMs: number;
  endUserId?: string | null;
  tags?: Record<string, string>;
  isCacheHit?: boolean;
}

function parseGeminiResponse(responseBody: any, endpoint: string, requestModel?: string) {
  const modelMatch = endpoint.match(/models\/([^:/]+)/);
  const model = responseBody?.modelVersion || requestModel || (modelMatch ? modelMatch[1] : 'unknown');
  const um = responseBody?.usageMetadata || {};
  const inputTokens = Number(um.promptTokenCount || 0);
  const outputTokens = Number(um.candidatesTokenCount || 0) + Number(um.thoughtsTokenCount || 0);
  const cachedInputTokens = Number(um.cachedContentTokenCount || 0);
  const reasoningTokens = Number(um.thoughtsTokenCount || 0);
  return { inputTokens, outputTokens, cachedInputTokens, reasoningTokens, model };
}

const OPENAI_COMPATIBLE_PROVIDERS = new Set(['openai', 'groq', 'openrouter', 'together', 'deepseek', 'custom']);

export class IngestionService {
  constructor(
    private pricingService: PricingService,
    private costCalculator: CostCalculator
  ) {}

  async processEvent(event: IngestionEvent) {
    const {
      resolvedKey,
      providerName,
      endpoint,
      responseBody,
      requestModel,
      providerRequestId = null,
      statusCode,
      latencyMs,
      endUserId,
      tags = {},
      isCacheHit = false,
    } = event;

    // Fast-path out if no team
    if (!resolvedKey.team_id) {
      console.warn('Skipping ingestion: no team assigned to key.');
      return;
    }

    // Parse provider metadata
    let metadata = {
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      reasoningTokens: 0,
      model: requestModel || 'unknown',
    };
    if (OPENAI_COMPATIBLE_PROVIDERS.has(providerName)) {
      metadata = parseOpenAIResponse(responseBody || {});
    } else if (providerName === 'anthropic') {
      metadata = parseAnthropicResponse(responseBody || {});
    } else if (providerName === 'gemini') {
      metadata = parseGeminiResponse(responseBody || {}, endpoint, requestModel);
    }
    if (metadata.model === 'unknown' && requestModel) {
      metadata.model = requestModel;
    }

    // Get pricing rule (org-specific override takes precedence over global default catalog)
    const rule = await this.pricingService.getActiveRule(
      providerName,
      metadata.model,
      new Date(),
      resolvedKey.org_id
    );
    
    let inputCost = 0;
    let cachedInputCost = 0;
    let outputCost = 0;
    let totalCost = 0;
    let pricingRuleId = null;

    if (rule && !isCacheHit) {
      pricingRuleId = rule.id;
      const cost = this.costCalculator.calculate(
        metadata.inputTokens,
        metadata.outputTokens,
        rule,
        metadata.cachedInputTokens
      );
      inputCost = cost.inputCost;
      cachedInputCost = cost.cachedInputCost;
      outputCost = cost.outputCost;
      totalCost = cost.totalCost;
    } else if (rule && isCacheHit) {
      // It's a cache hit. We have tokens, but cost is exactly 0.
      pricingRuleId = rule.id;
    }

    const client = await db.getClient();
    try {
      await client.query('BEGIN');

      // 1. Insert Usage Event (idempotent on provider_request_id when present and not a cache hit)
      const dedupeRequestId = isCacheHit ? null : providerRequestId;
      const usageRes = await client.query(`
        INSERT INTO usage_events (
          org_id, team_id, project_id, api_key_id, provider_id, 
          model, endpoint, input_units, output_units, cached_input_units, reasoning_units,
          status_code, latency_ms, provider_request_id, end_user_id, tags
        )
        SELECT $1, $2, $3, $4, id, $5, $6, $7, $8, $9, $10, $11, $12, $13, $15, $16
        FROM providers WHERE name = $14
        ON CONFLICT (provider_request_id) WHERE provider_request_id IS NOT NULL DO NOTHING
        RETURNING id, provider_id
      `, [
        resolvedKey.org_id, resolvedKey.team_id, resolvedKey.project_id, resolvedKey.id,
        metadata.model, endpoint, metadata.inputTokens, metadata.outputTokens,
        metadata.cachedInputTokens, metadata.reasoningTokens,
        statusCode, latencyMs, dedupeRequestId, providerName, endUserId || null, JSON.stringify(tags)
      ]);

      if (usageRes.rows.length === 0) {
        // Either duplicate provider_request_id or unseeded provider
        const providerCheck = await client.query('SELECT id FROM providers WHERE name = $1', [providerName]);
        await client.query('ROLLBACK');
        if (providerCheck.rows.length === 0) {
          throw new Error(`Provider '${providerName}' is missing from providers table. Run database migrations.`);
        }
        return; // Idempotent duplicate — already ingested
      }

      const usageEventId = usageRes.rows[0].id;
      const providerId = usageRes.rows[0].provider_id;

      // Update key last_used_at
      await client.query('UPDATE api_keys SET last_used_at = now() WHERE id = $1', [resolvedKey.id]);

      // 2. Insert Cost Record (if pricing rule exists)
      if (pricingRuleId) {
        await client.query(`
          INSERT INTO cost_records (usage_event_id, pricing_rule_id, input_cost, cached_input_cost, output_cost, total_cost)
          VALUES ($1, $2, $3, $4, $5, $6)
        `, [usageEventId, pricingRuleId, inputCost, cachedInputCost, outputCost, totalCost]);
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

      const rollupTags: Record<string, string> = { ...tags };
      if (endUserId) {
        rollupTags['user'] = endUserId;
      }

      // 4. Update Tag Rollup
      for (const [tagKey, tagValue] of Object.entries(rollupTags)) {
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

      if (totalCost > 0) {
        ProxyConfigCache.invalidateTeamBudget(resolvedKey.team_id).catch(() => {});
      }

      RealtimeService.publishUsageEvent({
        id: usageEventId,
        org_id: resolvedKey.org_id,
        team_id: resolvedKey.team_id,
        project_id: resolvedKey.project_id,
        provider_name: providerName,
        model: metadata.model,
        endpoint,
        input_units: metadata.inputTokens,
        output_units: metadata.outputTokens,
        cached_input_units: metadata.cachedInputTokens,
        reasoning_units: metadata.reasoningTokens,
        status_code: statusCode,
        latency_ms: latencyMs,
        total_cost: totalCost,
        created_at: new Date().toISOString(),
      });
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('Failed to ingest event:', err);
      throw err; // Let BullMQ record failure and retry
    } finally {
      client.release();
    }
  }
}
