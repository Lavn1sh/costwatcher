import cron from 'node-cron';
import { db } from '../db/client';
import { AlertingService } from '../services/alerting.service';
import { withDistributedLock } from '../utils/distributedLock';

/**
 * Runs every 15 minutes.
 * Compares the cost of the last 15 minutes with the historical mean and stddev
 * of 15-minute intervals over the last 7 days.
 */
export const startAnomalyDetector = () => {
  const intervalMin = Math.max(1, Math.min(59, parseInt(process.env.ANOMALY_CHECK_INTERVAL_MIN || '15', 10) || 15));
  const task = cron.schedule(`*/${intervalMin} * * * *`, async () => {
    try {
      const { acquired } = await withDistributedLock('cron:anomaly-detector', 10 * 60 * 1000, async () => {
        console.log('[Job:AnomalyDetector] Running detection cycle...');
        await runDetection();
      });
      if (!acquired) return;
    } catch (err) {
      console.error('[Job:AnomalyDetector] Error running detection cycle:', err);
    }
  });
  return () => task.stop();
};

async function runDetection() {
  const THRESHOLD_MULTIPLIER = parseFloat(process.env.ANOMALY_THRESHOLD || '2.0') || 2.0;
  const MIN_SAMPLES = parseInt(process.env.ANOMALY_MIN_SAMPLES || '7', 10) || 7;

  // 1. Get historical baseline (mean and stddev of 15-minute intervals over the last 7 days)
  const historicalQuery = `
    WITH intervals AS (
      SELECT
        ue.org_id,
        ue.team_id,
        ue.provider_id,
        date_trunc('hour', ue.created_at) + floor(extract(minute from ue.created_at) / 15) * interval '15 min' AS time_bucket,
        SUM(cr.total_cost) AS bucket_cost
      FROM cost_records cr
      JOIN usage_events ue ON cr.usage_event_id = ue.id
      WHERE ue.created_at >= now() - interval '7 days'
        AND ue.created_at < now() - interval '15 minutes'
      GROUP BY ue.org_id, ue.team_id, ue.provider_id, time_bucket
    )
    SELECT
      org_id,
      team_id,
      provider_id,
      AVG(bucket_cost) AS mean_cost,
      STDDEV(bucket_cost) AS stddev_cost,
      COUNT(bucket_cost) AS sample_size
    FROM intervals
    GROUP BY org_id, team_id, provider_id;
  `;

  // 2. Get current 15 minute cost
  const currentQuery = `
    SELECT
      ue.org_id,
      ue.team_id,
      ue.provider_id,
      SUM(cr.total_cost) AS current_cost
    FROM cost_records cr
    JOIN usage_events ue ON cr.usage_event_id = ue.id
    WHERE ue.created_at >= now() - interval '15 minutes'
    GROUP BY ue.org_id, ue.team_id, ue.provider_id;
  `;

  const [historicalRes, currentRes] = await Promise.all([
    db.query(historicalQuery),
    db.query(currentQuery)
  ]);

  const baselines = historicalRes.rows;
  const currents = currentRes.rows;

  for (const current of currents) {
    const { org_id, team_id, provider_id, current_cost } = current;
    const baseline = baselines.find(b => b.team_id === team_id && b.provider_id === provider_id);

    if (!baseline) continue;

    const sampleSize = parseInt(baseline.sample_size, 10);
    if (sampleSize < MIN_SAMPLES) continue;

    const meanCost = parseFloat(baseline.mean_cost);
    const stddevCost = parseFloat(baseline.stddev_cost) || 0; // If stddev is null (e.g. sample size 1), it's 0

    const threshold = meanCost + (THRESHOLD_MULTIPLIER * stddevCost);
    const currentCostFloat = parseFloat(current_cost);

    if (currentCostFloat > threshold && currentCostFloat > meanCost * 1.5) {
      // It's an anomaly!
      const providerRes = await db.query('SELECT name FROM providers WHERE id = $1', [provider_id]);
      const providerName = providerRes.rows[0]?.name || 'Unknown Provider';

      const title = `Spike detected for ${providerName}`;
      const details = {
        provider_name: providerName,
        current_cost: currentCostFloat,
        historical_mean: meanCost,
        historical_stddev: stddevCost,
        threshold: threshold,
        interval: '15m'
      };

      await AlertingService.createAlert(
        org_id,
        team_id,
        'anomaly',
        'high',
        title,
        details
      );
    }
  }
}

// Allow manual triggering for tests
export const triggerAnomalyDetector = async () => {
  await runDetection();
};
