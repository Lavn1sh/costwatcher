import './config/env';
import { createApp } from './app';
import { startAnomalyDetector } from './jobs/anomaly-detector';
import { startBudgetMonitor } from './jobs/budget-monitor';
import { startPolicyEngine } from './jobs/policy-engine';
import { startEfficiencyRecommender } from './jobs/efficiency-recommender';
import { startRollupReconciler, startWeeklyDigest, startRetentionPruner } from './jobs/maintenance-jobs';
import { initIngestionWorker, closeIngestionQueue } from './jobs/queue';
import { RealtimeService } from './services/realtime.service';
import { db } from './db/client';
import { logger } from './utils/logger';
import { getDeploymentMode, getServiceRole, shouldRunCronJobs, shouldRunWorkers } from './config/runtime';

const port = process.env.PORT || 3000;

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught Exception');
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error({ reason, promise }, 'Unhandled Rejection');
});

const app = createApp();

const runCrons = shouldRunCronJobs();
const runWorkers = shouldRunWorkers();

const stopJobs = runCrons
  ? [
      startAnomalyDetector(),
      startBudgetMonitor(),
      startPolicyEngine(),
      startEfficiencyRecommender(),
      startRollupReconciler(),
      startWeeklyDigest(),
      startRetentionPruner(),
    ]
  : [];

if (runWorkers) {
  initIngestionWorker();
}

const server = app.listen(port, () => {
  logger.info(
    { port, deploymentMode: getDeploymentMode(), serviceRole: getServiceRole(), runWorkers, runCrons },
    `CostWatcher server running on port ${port}`
  );
});

let isShuttingDown = false;
async function gracefulShutdown(signal: string) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info({ signal }, 'Received shutdown signal, draining connections...');

  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out after 15s, forcing exit.');
    process.exit(1);
  }, 15000);
  forceExitTimer.unref();

  try {
    // 1. Stop scheduling new background jobs
    for (const stop of stopJobs) {
      try {
        stop();
      } catch {
        // ignore
      }
    }

    // 2. Stop accepting new HTTP requests and wait for in-flight responses
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

    // 3. Drain Realtime SSE pub/sub, BullMQ ingestion worker, queue, and Redis
    await RealtimeService.close();
    await closeIngestionQueue();

    // 4. Close Postgres connection pool
    await db.close();

    logger.info('Graceful shutdown complete.');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'Error during graceful shutdown');
    process.exit(1);
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
