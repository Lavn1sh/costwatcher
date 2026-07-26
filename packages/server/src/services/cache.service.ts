import Redis from 'ioredis';
import crypto from 'crypto';

// Use same Redis connection as BullMQ
const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
const redis = new Redis(redisUrl);

export class CacheService {
  /**
   * Generates a deterministic hash for a given prompt payload.
   */
  static generateHash(teamId: string, model: string, messages: any[], temperature?: number): string {
    const payload = JSON.stringify({ teamId, model, messages, temperature });
    return crypto.createHash('sha256').update(payload).digest('hex');
  }

  /**
   * Retrieves a cached response from Redis if it exists.
   */
  static async get(hash: string): Promise<any | null> {
    try {
      const data = await redis.get(`cache:llm:${hash}`);
      if (data) return JSON.parse(data);
      return null;
    } catch (err) {
      console.error('[CacheService] Error reading from Redis:', err);
      return null;
    }
  }

  /**
   * Stores a response in Redis with a given TTL (in seconds).
   */
  static async set(hash: string, response: any, ttlSeconds: number = 3600): Promise<void> {
    try {
      await redis.set(`cache:llm:${hash}`, JSON.stringify(response), 'EX', ttlSeconds);
    } catch (err) {
      console.error('[CacheService] Error writing to Redis:', err);
    }
  }
}
