import { db } from '../db/client';

export interface ResolvedKey {
  id: string;
  team_id: string;
  project_id: string | null;
  org_id: string;
}

export class KeyResolver {
  // Simple in-memory cache for MVP (would use Redis in prod)
  private cache = new Map<string, ResolvedKey & { expiresAt: number }>();

  async resolveKey(keyHash: string): Promise<ResolvedKey | null> {
    const cached = this.cache.get(keyHash);
    if (cached && cached.expiresAt > Date.now()) {
      return cached;
    }

    const result = await db.query(`
      SELECT k.id, k.team_id, k.project_id, t.org_id 
      FROM api_keys k
      JOIN teams t ON k.team_id = t.id
      WHERE k.key_hash = $1 AND k.is_active = true
    `, [keyHash]);

    if (result.rows.length === 0) return null;

    const resolved = result.rows[0];
    this.cache.set(keyHash, { ...resolved, expiresAt: Date.now() + 60000 }); // 1 min cache
    return resolved;
  }
}
