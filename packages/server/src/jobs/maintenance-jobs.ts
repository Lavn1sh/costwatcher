import cron from 'node-cron';
import * as nodemailer from 'nodemailer';
import { db } from '../db/client';
import { withDistributedLock } from '../utils/distributedLock';

/**
 * Reconciles daily_team_cost rollups over the past 7 days against raw usage_events + cost_records.
 * Only updates tuples that have raw usage_events in the window so manually seeded demo data isn't wiped.
 */
export async function reconcileDailyRollups(): Promise<number> {
  const res = await db.query(`
    WITH raw_agg AS (
      SELECT
        ue.org_id,
        ue.team_id,
        ue.provider_id,
        COALESCE(ue.model, 'unknown') as model,
        ue.created_at::date as date,
        COALESCE(SUM(cr.total_cost), 0) as total_cost,
        COALESCE(SUM(ue.input_units), 0) as total_input_units,
        COALESCE(SUM(ue.output_units), 0) as total_output_units,
        COUNT(*)::int as request_count
      FROM usage_events ue
      LEFT JOIN cost_records cr ON cr.usage_event_id = ue.id
      WHERE ue.created_at >= current_date - interval '7 days'
      GROUP BY ue.org_id, ue.team_id, ue.provider_id, COALESCE(ue.model, 'unknown'), ue.created_at::date
    )
    INSERT INTO daily_team_cost (
      org_id, team_id, provider_id, model, date,
      total_cost, total_input_units, total_output_units, request_count, updated_at
    )
    SELECT org_id, team_id, provider_id, model, date,
           total_cost, total_input_units, total_output_units, request_count, now()
    FROM raw_agg
    ON CONFLICT (team_id, provider_id, model, date)
    DO UPDATE SET
      total_cost = EXCLUDED.total_cost,
      total_input_units = EXCLUDED.total_input_units,
      total_output_units = EXCLUDED.total_output_units,
      request_count = EXCLUDED.request_count,
      updated_at = now()
    WHERE daily_team_cost.total_cost <> EXCLUDED.total_cost
       OR daily_team_cost.request_count <> EXCLUDED.request_count
    RETURNING id
  `);
  return res.rowCount ?? 0;
}

/**
 * Sends a 7-day executive spend digest email to org owners & admins when SMTP is configured.
 */
export async function sendWeeklyDigests(): Promise<void> {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return;
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });

  const orgsRes = await db.query('SELECT id, name FROM organizations');
  for (const org of orgsRes.rows) {
    try {
      const [adminsRes, summaryRes, topTeamsRes] = await Promise.all([
        db.query(
          `SELECT email FROM users WHERE org_id = $1 AND role IN ('org_owner', 'org_admin')`,
          [org.id]
        ),
        db.query(
          `SELECT COALESCE(SUM(total_cost), 0) as spend, COALESCE(SUM(request_count), 0) as reqs
           FROM daily_team_cost
           WHERE org_id = $1 AND date >= current_date - interval '7 days'`,
          [org.id]
        ),
        db.query(
          `SELECT t.name, COALESCE(SUM(d.total_cost), 0) as spend
           FROM daily_team_cost d
           JOIN teams t ON d.team_id = t.id
           WHERE d.org_id = $1 AND d.date >= current_date - interval '7 days'
           GROUP BY t.name
           ORDER BY spend DESC
           LIMIT 5`,
          [org.id]
        ),
      ]);

      if (adminsRes.rows.length === 0) continue;
      const totalSpend = Number(summaryRes.rows[0]?.spend || 0);
      const totalReqs = Number(summaryRes.rows[0]?.reqs || 0);
      const teamLines = topTeamsRes.rows
        .map((r: any) => `  - ${r.name}: $${Number(r.spend).toFixed(2)}`)
        .join('\n');

      await transporter.sendMail({
        from: process.env.ALERT_FROM_EMAIL || 'alerts@costwatcher.local',
        to: adminsRes.rows.map((r: any) => r.email).join(','),
        subject: `[CostWatcher] Weekly AI Spend Digest — ${org.name}`,
        text: [
          `Weekly Spend Summary for ${org.name} (Last 7 Days)`,
          ``,
          `Total Spend: $${totalSpend.toFixed(2)}`,
          `Total Requests: ${totalReqs.toLocaleString()}`,
          ``,
          `Top Teams:`,
          teamLines || '  (No usage recorded)',
        ].join('\n'),
      });
    } catch (err) {
      console.error(`[Job:WeeklyDigest] Failed for org ${org.id}:`, err);
    }
  }
}

export const startRollupReconciler = () => {
  // Run daily at 03:00 UTC
  const task = cron.schedule('0 3 * * *', async () => {
    try {
      await withDistributedLock('cron:rollup-reconciler', 30 * 60 * 1000, async () => {
        const updated = await reconcileDailyRollups();
        console.log(`[Job:RollupReconciler] Reconciled ${updated} rollup row(s).`);
      });
    } catch (err) {
      console.error('[Job:RollupReconciler] Error reconciling rollups:', err);
    }
  });
  return () => task.stop();
};

export const startWeeklyDigest = () => {
  // Run every Monday at 08:00 UTC
  const task = cron.schedule('0 8 * * 1', async () => {
    try {
      await withDistributedLock('cron:weekly-digest', 30 * 60 * 1000, async () => {
        await sendWeeklyDigests();
        console.log('[Job:WeeklyDigest] Weekly digest emails processed.');
      });
    } catch (err) {
      console.error('[Job:WeeklyDigest] Error sending weekly digests:', err);
    }
  });
  return () => task.stop();
};

/**
 * Prunes raw usage_events older than USAGE_RETENTION_DAYS while preserving
 * daily_team_cost and daily_tag_cost rollups. Set USAGE_RETENTION_DAYS=0 (default) to keep forever.
 */
export async function pruneOldUsageEvents(retentionDays?: number): Promise<number> {
  const days = retentionDays ?? Number(process.env.USAGE_RETENTION_DAYS || 0);
  if (!Number.isFinite(days) || days <= 0) {
    return 0;
  }

  const wholeDays = Math.floor(days);
  const res = await db.query(
    `DELETE FROM usage_events
     WHERE created_at < now() - ($1::int * interval '1 day')`,
    [wholeDays]
  );
  return res.rowCount ?? 0;
}

export const startRetentionPruner = () => {
  // Run daily at 04:00 UTC (after 03:00 rollup reconciliation)
  const task = cron.schedule('0 4 * * *', async () => {
    try {
      await withDistributedLock('cron:retention-pruner', 30 * 60 * 1000, async () => {
        const deleted = await pruneOldUsageEvents();
        if (deleted > 0) {
          console.log(`[Job:RetentionPruner] Pruned ${deleted} raw usage event(s).`);
        }
      });
    } catch (err) {
      console.error('[Job:RetentionPruner] Error pruning usage events:', err);
    }
  });
  return () => task.stop();
};
