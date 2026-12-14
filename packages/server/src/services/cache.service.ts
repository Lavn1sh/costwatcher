import crypto from 'crypto';
import { connection as redis } from '../jobs/queue';

export interface CacheKeyInput {
  teamId: string;
  providerName: string;
  endpoint: string;
  body: Record<string, any>;
}

export class CacheService {
  /**
   * Generates a deterministic hash for a given prompt payload, including system prompt,
   * tools, response format, and sampling parameters to avoid cross-request collisions.
   */
  static generateHash(input: CacheKeyInput): string {
    const { teamId, providerName, endpoint, body } = input;
    const payload = JSON.stringify({
      teamId,
      providerName,
      endpoint,
      model: body.model,
      messages: body.messages,
      contents: body.contents,
      system: body.system,
      systemInstruction: body.systemInstruction,
      tools: body.tools,
      tool_choice: body.tool_choice,
      response_format: body.response_format,
      temperature: body.temperature,
      top_p: body.top_p,
      max_tokens: body.max_tokens,
      max_completion_tokens: body.max_completion_tokens,
      seed: body.seed,
    });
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
