import '../config/env';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { IngestionService, IngestionEvent } from '../ingestion/ingestionService';
import { PricingService } from '../pricing/pricingService';
import { CostCalculator } from '../pricing/costCalculator';

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
export const connection = new Redis(redisUrl, {
  maxRetriesPerRequest: null, // Required by bullmq
  lazyConnect: Boolean(process.env.VITEST) && process.env.INTEGRATION_TEST !== 'true',
});

connection.on('error', (err: Error) => {
  console.error('[Redis] Connection error:', err.message);
});

// Setup Queue
export const ingestionQueue = new Queue('ingestion', { connection });

// Setup Worker
let ingestionWorker: Worker | null = null;

export function initIngestionWorker() {
  if (ingestionWorker) return;
  
  const pricingService = new PricingService();
  const costCalculator = new CostCalculator();
  const ingestionService = new IngestionService(pricingService, costCalculator);

  ingestionWorker = new Worker(
    'ingestion',
    async (job) => {
      const event = job.data as IngestionEvent;
      await ingestionService.processEvent(event);
    },
    { connection }
  );

  ingestionWorker.on('failed', (job, err) => {
    console.error(`Job ${job?.id} failed:`, err);
  });
}

export async function closeIngestionQueue(): Promise<void> {
  if (ingestionWorker) {
    await ingestionWorker.close();
    ingestionWorker = null;
  }
  await ingestionQueue.close();
  await connection.quit().catch(() => {});
}
