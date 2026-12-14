import { db } from '../db/client';
import { connection as redis } from '../jobs/queue';

export interface ResolvedKey {
  id: string;
  team_id: string;
  project_id: string | null;
  org_id: string;
  expires_at?: string | null;
  allowed_models?: string[] | null;
  rate_limit_rpm?: number | null;
}

const API_KEY_CACHE_TTL_SECONDS = 300;

export class KeyResolver {
  async resolveKey(keyHash: string): Promise<ResolvedKey | null> {
    const cacheKey = `proxy:apikey:${keyHash}`;
    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        return cached === '__INVALID__' ? null : (JSON.parse(cached) as ResolvedKey);
      }
    } catch {
      // Fall back to Postgres if Redis is unavailable
    }

    const result = await db.query(`
      SELECT k.id, k.team_id, k.project_id, t.org_id,
             k.expires_at, k.allowed_models, k.rate_limit_rpm
      FROM api_keys k
      JOIN teams t ON k.team_id = t.id
      WHERE k.key_hash = $1 AND k.is_active = true
    `, [keyHash]);

    if (result.rows.length === 0) {
      // Cache invalid misses briefly (15s) to blunt brute-force floods against Postgres
      redis.set(cacheKey, '__INVALID__', 'EX', 15).catch(() => {});
      return null;
    }

    const resolved: ResolvedKey = result.rows[0];
    redis.set(cacheKey, JSON.stringify(resolved), 'EX', API_KEY_CACHE_TTL_SECONDS).catch(() => {});
    return resolved;
  }

  static async invalidate(keyHash: string): Promise<void> {
    await redis.del(`proxy:apikey:${keyHash}`).catch(() => {});
  }
}
