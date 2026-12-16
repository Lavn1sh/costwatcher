import { EventEmitter } from 'events';
import Redis from 'ioredis';
import { connection as redisPublisher } from '../jobs/queue';

export interface LiveUsageEventPayload {
  id: string;
  org_id: string;
  team_id: string;
  team_name?: string;
  project_id?: string | null;
  provider_name: string;
  model: string;
  endpoint: string;
  input_units: number;
  output_units: number;
  cached_input_units: number;
  reasoning_units: number;
  status_code: number;
  latency_ms: number;
  total_cost: number;
  created_at: string;
}

const CHANNEL = 'costwatcher:live_usage';
const emitter = new EventEmitter();
emitter.setMaxListeners(500);

let subscriber: Redis | null = null;

function ensureSubscriber() {
  if (subscriber) return;
  const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
  subscriber = new Redis(redisUrl, { maxRetriesPerRequest: null });
  subscriber.on('error', (err: Error) => {
    console.error('[RealtimeService] Redis subscriber error:', err.message);
  });
  subscriber.subscribe(CHANNEL).catch((err: Error) => {
    console.error('[RealtimeService] Failed to subscribe to Redis channel:', err.message);
  });
  subscriber.on('message', (channel: string, message: string) => {
    if (channel !== CHANNEL) return;
    try {
      const payload = JSON.parse(message) as LiveUsageEventPayload;
      emitter.emit('usage', payload);
    } catch {
      // Ignore malformed pub/sub payloads
    }
  });
}

export class RealtimeService {
  static publishUsageEvent(event: LiveUsageEventPayload): void {
    const serialized = JSON.stringify(event);
    redisPublisher.publish(CHANNEL, serialized).catch(() => {
      // Fallback to local-only delivery if Redis pub/sub is temporarily unreachable
      emitter.emit('usage', event);
    });
  }

  static subscribe(listener: (event: LiveUsageEventPayload) => void): () => void {
    ensureSubscriber();
    emitter.on('usage', listener);
    return () => {
      emitter.off('usage', listener);
    };
  }

  static getActiveSubscriberCount(): number {
    return emitter.listenerCount('usage');
  }

  static async close(): Promise<void> {
    emitter.removeAllListeners();
    if (subscriber) {
      await subscriber.quit().catch(() => {});
      subscriber = null;
    }
  }
}
