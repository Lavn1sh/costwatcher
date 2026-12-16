import './config/env';
import { startAnomalyDetector } from './jobs/anomaly-detector';
import { startBudgetMonitor } from './jobs/budget-monitor';
import { startPolicyEngine } from './jobs/policy-engine';
import { startEfficiencyRecommender } from './jobs/efficiency-recommender';
import { startRollupReconciler, startWeeklyDigest, startRetentionPruner } from './jobs/maintenance-jobs';
import { initIngestionWorker, closeIngestionQueue } from './jobs/queue';
import { db } from './db/client';
import { logger } from './utils/logger';
import { getDeploymentMode } from './config/runtime';

/**
 * Standalone background worker entrypoint for multi-replica / Cloud SaaS deployments.
 * Runs the BullMQ ingestion worker + distributed-locked cron schedulers without binding an HTTP port.
 *
 * Usage:
 *   node packages/server/dist/worker.js
 */

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, '[Worker] Uncaught Exception');
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error({ reason, promise }, '[Worker] Unhandled Rejection');
});

const runCrons = process.env.RUN_CRON_JOBS?.trim().toLowerCase() !== 'false';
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

initIngestionWorker();

logger.info(
  { deploymentMode: getDeploymentMode(), runCrons },
  'CostWatcher background worker started'
);

let isShuttingDown = false;
async function gracefulShutdown(signal: string) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info({ signal }, '[Worker] Received shutdown signal, draining jobs...');

  const forceExitTimer = setTimeout(() => {
    logger.error('[Worker] Graceful shutdown timed out after 15s, forcing exit.');
    process.exit(1);
  }, 15000);
  forceExitTimer.unref();

  try {
    for (const stop of stopJobs) {
      try {
        stop();
      } catch {
        // ignore
      }
    }
    await closeIngestionQueue();
    await db.close();
    logger.info('[Worker] Graceful shutdown complete.');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, '[Worker] Error during graceful shutdown');
    process.exit(1);
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
