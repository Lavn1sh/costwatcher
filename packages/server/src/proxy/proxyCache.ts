import { db } from '../db/client';
import { connection as redis } from '../jobs/queue';

export interface CachedBudgetState {
  hasBudget: boolean;
  budget: number;
  spend: number;
  enforcementMode: 'alert' | 'block';
}

export interface CachedTeamCacheSettings {
  cacheEnabled: boolean;
  cacheTtlSeconds: number;
}

export interface CachedProviderConnection {
  encryptedKey: string;
  customBaseUrl: string | null;
}

const BUDGET_TTL_SECONDS = 15;
const TEAM_CACHE_TTL_SECONDS = 300;
const PROVIDER_KEY_TTL_SECONDS = 300;

function currentMonthKey(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export class ProxyConfigCache {
  // ---------------------------------------------------------------------------
  // Team Monthly Budget Status
  // ---------------------------------------------------------------------------
  static async getTeamBudgetState(teamId: string): Promise<CachedBudgetState> {
    const cacheKey = `proxy:budget:${teamId}:${currentMonthKey()}`;
    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        return JSON.parse(cached) as CachedBudgetState;
      }
    } catch {
      // Fall back to Postgres if Redis is unavailable
    }

    const budgetRes = await db.query(
      `SELECT b.amount as budget, b.enforcement_mode, COALESCE(SUM(d.total_cost), 0) as spend
       FROM budgets b
       LEFT JOIN daily_team_cost d ON d.team_id = b.team_id AND date_trunc('month', d.date) = b.month
       WHERE b.team_id = $1 AND b.month = date_trunc('month', now())::date
       GROUP BY b.amount, b.enforcement_mode`,
      [teamId]
    );

    const state: CachedBudgetState =
      budgetRes.rows.length > 0
        ? {
            hasBudget: true,
            budget: Number(budgetRes.rows[0].budget),
            spend: Number(budgetRes.rows[0].spend),
            enforcementMode: budgetRes.rows[0].enforcement_mode === 'block' ? 'block' : 'alert',
          }
        : { hasBudget: false, budget: 0, spend: 0, enforcementMode: 'alert' };

    redis.set(cacheKey, JSON.stringify(state), 'EX', BUDGET_TTL_SECONDS).catch(() => {});
    return state;
  }

  static async invalidateTeamBudget(teamId: string): Promise<void> {
    const cacheKey = `proxy:budget:${teamId}:${currentMonthKey()}`;
    await redis.del(cacheKey).catch(() => {});
  }

  // ---------------------------------------------------------------------------
  // Team Prompt-Cache Settings
  // ---------------------------------------------------------------------------
  static async getTeamCacheSettings(teamId: string): Promise<CachedTeamCacheSettings> {
    const cacheKey = `proxy:team-cache:${teamId}`;
    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        return JSON.parse(cached) as CachedTeamCacheSettings;
      }
    } catch {
      // Fall back to Postgres
    }

    const teamRes = await db.query(
      'SELECT cache_enabled, cache_ttl_seconds FROM teams WHERE id = $1',
      [teamId]
    );

    const settings: CachedTeamCacheSettings =
      teamRes.rows.length > 0
        ? {
            cacheEnabled: Boolean(teamRes.rows[0].cache_enabled),
            cacheTtlSeconds: Number(teamRes.rows[0].cache_ttl_seconds) || 3600,
          }
        : { cacheEnabled: false, cacheTtlSeconds: 3600 };

    redis.set(cacheKey, JSON.stringify(settings), 'EX', TEAM_CACHE_TTL_SECONDS).catch(() => {});
    return settings;
  }

  static async invalidateTeamCacheSettings(teamId: string): Promise<void> {
    await redis.del(`proxy:team-cache:${teamId}`).catch(() => {});
  }

  // ---------------------------------------------------------------------------
  // Encrypted Provider Connection (ciphertext + optional custom_base_url)
  // Uses a per-(org, provider) version counter for O(1) invalidation across teams.
  // ---------------------------------------------------------------------------
  static async getProviderConnection(
    orgId: string,
    teamId: string,
    provider: string
  ): Promise<CachedProviderConnection | null> {
    const versionKey = `proxy:provider-ver:${orgId}:${provider}`;
    let version = '0';
    try {
      version = (await redis.get(versionKey)) || '0';
      const cacheKey = `proxy:provider-conn:${orgId}:${teamId}:${provider}:v${version}`;
      const cached = await redis.get(cacheKey);
      if (cached !== null) {
        return cached === '__NONE__' ? null : (JSON.parse(cached) as CachedProviderConnection);
      }
    } catch {
      // Fall back to Postgres
    }

    const keyRes = await db.query(
      `SELECT encrypted_key, custom_base_url FROM provider_keys
       WHERE org_id = $1 AND provider = $2 AND (team_id = $3 OR team_id IS NULL)
       ORDER BY team_id NULLS LAST LIMIT 1`,
      [orgId, provider, teamId]
    );

    const conn: CachedProviderConnection | null =
      keyRes.rows.length > 0
        ? {
            encryptedKey: keyRes.rows[0].encrypted_key,
            customBaseUrl: keyRes.rows[0].custom_base_url || null,
          }
        : null;

    const cacheKey = `proxy:provider-conn:${orgId}:${teamId}:${provider}:v${version}`;
    redis
      .set(cacheKey, conn ? JSON.stringify(conn) : '__NONE__', 'EX', PROVIDER_KEY_TTL_SECONDS)
      .catch(() => {});

    return conn;
  }

  static async getEncryptedProviderKey(
    orgId: string,
    teamId: string,
    provider: string
  ): Promise<string | null> {
    const conn = await this.getProviderConnection(orgId, teamId, provider);
    return conn ? conn.encryptedKey : null;
  }

  static async invalidateProviderKey(orgId: string, provider: string): Promise<void> {
    const versionKey = `proxy:provider-ver:${orgId}:${provider}`;
    await redis.incr(versionKey).catch(() => {});
  }

  // ---------------------------------------------------------------------------
  // Per-Key Fixed-Window RPM Limiter
  // ---------------------------------------------------------------------------
  static async checkKeyRateLimit(
    keyId: string,
    rpmLimit: number
  ): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
    const currentMinute = Math.floor(Date.now() / 60000);
    const redisKey = `proxy:rpm:${keyId}:${currentMinute}`;
    const secondsLeft = Math.max(1, 60 - (Math.floor(Date.now() / 1000) % 60));
    try {
      const count = await redis.incr(redisKey);
      if (count === 1) {
        await redis.expire(redisKey, 70);
      }
      return {
        allowed: count <= rpmLimit,
        remaining: Math.max(0, rpmLimit - count),
        retryAfterSeconds: secondsLeft,
      };
    } catch {
      // Fail open if Redis is temporarily unavailable
      return { allowed: true, remaining: rpmLimit, retryAfterSeconds: 0 };
    }
  }

  // ---------------------------------------------------------------------------
  // Per-Organization Fixed-Window RPM Limiter (noisy-neighbor protection)
  // ---------------------------------------------------------------------------
  static async checkOrgRateLimit(
    orgId: string,
    rpmLimit: number
  ): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
    const currentMinute = Math.floor(Date.now() / 60000);
    const redisKey = `org:${orgId}:proxy:rpm:${currentMinute}`;
    const secondsLeft = Math.max(1, 60 - (Math.floor(Date.now() / 1000) % 60));
    try {
      const count = await redis.incr(redisKey);
      if (count === 1) {
        await redis.expire(redisKey, 70);
      }
      return {
        allowed: count <= rpmLimit,
        remaining: Math.max(0, rpmLimit - count),
        retryAfterSeconds: secondsLeft,
      };
    } catch {
      // Fail open if Redis is temporarily unavailable
      return { allowed: true, remaining: rpmLimit, retryAfterSeconds: 0 };
    }
  }
}
