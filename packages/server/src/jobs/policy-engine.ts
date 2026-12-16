import cron from 'node-cron';
import { db } from '../db/client';
import { NotificationService } from '../services/notification.service';
import { connection as redis } from './queue';
import { withDistributedLock } from '../utils/distributedLock';

/**
 * Runs every 5 minutes.
 * Evaluates active policies against cost rollups.
 */
export const startPolicyEngine = () => {
  const task = cron.schedule('*/5 * * * *', async () => {
    try {
      await withDistributedLock('cron:policy-engine', 4 * 60 * 1000, async () => {
        console.log('[Job:PolicyEngine] Evaluating policies...');
        await evaluatePolicies();
      });
    } catch (err) {
      console.error('[Job:PolicyEngine] Error evaluating policies:', err);
    }
  });
  return () => task.stop();
};

async function evaluatePolicies() {
  // Fetch active policies
  const policiesRes = await db.query(
    `SELECT p.id, p.org_id, p.team_id, p.name, p.condition_type, p.condition_value, p.severity,
            COALESCE(
              jsonb_agg(
                jsonb_build_object('id', c.id, 'name', c.name, 'type', c.type, 'config', c.config, 'is_active', c.is_active, 'signing_secret', c.signing_secret)
              ) FILTER (WHERE c.id IS NOT NULL), '[]'
            ) as channels
     FROM policies p
     LEFT JOIN policy_channels pc ON p.id = pc.policy_id
     LEFT JOIN notification_channels c ON pc.channel_id = c.id
     WHERE p.is_active = true
     GROUP BY p.id`
  );

  const policies = policiesRes.rows;
  if (policies.length === 0) return;

  const today = new Date().toISOString().split('T')[0];

  for (const policy of policies) {
    const { condition_type, condition_value, org_id, team_id } = policy;
    
    // Evaluate daily_spend_exceeds
    if (condition_type === 'daily_spend_exceeds') {
      const threshold = parseFloat(condition_value.amount);
      if (isNaN(threshold)) continue;

      let query = `SELECT SUM(total_cost) as total FROM daily_team_cost WHERE date = $1 AND org_id = $2`;
      const params: any[] = [today, org_id];

      if (team_id) {
        query += ` AND team_id = $3`;
        params.push(team_id);
      }

      const res = await db.query(query, params);
      const spend = parseFloat(res.rows[0]?.total || '0');

      if (spend > threshold) {
        await triggerAlert(policy, `Daily spend of $${spend.toFixed(2)} exceeded threshold of $${threshold.toFixed(2)}.`);
      }
    }

    // Evaluate budget_percentage_exceeds
    if (condition_type === 'budget_percentage_exceeds') {
      const pctThreshold = parseFloat(condition_value.percentage);
      if (isNaN(pctThreshold) || !team_id) continue; // Requires team_id for budget

      const query = `
        SELECT b.amount as budget, COALESCE(SUM(d.total_cost), 0) as spend
        FROM budgets b
        LEFT JOIN daily_team_cost d ON d.team_id = b.team_id AND date_trunc('month', d.date) = b.month
        WHERE b.team_id = $1 AND b.month = date_trunc('month', now())::date
        GROUP BY b.amount
      `;
      const res = await db.query(query, [team_id]);
      if (res.rows.length === 0) continue;

      const budget = parseFloat(res.rows[0].budget);
      const spend = parseFloat(res.rows[0].spend);
      if (budget <= 0) continue;

      const pct = (spend / budget) * 100;
      if (pct > pctThreshold) {
        await triggerAlert(policy, `Budget utilization is at ${pct.toFixed(1)}% (Threshold: ${pctThreshold}%).`);
      }
    }
  }
}

async function triggerAlert(policy: any, message: string) {
  const today = new Date().toISOString().split('T')[0];
  const debounceKey = `policy:triggered:${policy.id}:${today}`;

  // Debounce: only trigger a given policy once per calendar day to avoid 5-minute alert storms
  try {
    const alreadyTriggered = await redis.set(debounceKey, '1', 'EX', 86400, 'NX');
    if (!alreadyTriggered) {
      return;
    }
  } catch (err) {
    console.error('[PolicyEngine] Redis debounce failed, checking alerts table fallback:', err);
  }

  console.log(`[PolicyEngine] Triggering Alert for Policy: ${policy.name}`);

  // Persist into alerts table when scoped to a team (alerts.team_id is NOT NULL)
  if (policy.team_id) {
    try {
      await db.query(
        `INSERT INTO alerts (org_id, team_id, type, severity, status, title, details, notified_at)
         VALUES ($1, $2, 'policy', $3, 'open', $4, $5, now())`,
        [
          policy.org_id,
          policy.team_id,
          policy.severity,
          `Policy Breached: ${policy.name}`,
          JSON.stringify({ policy_id: policy.id, policy_name: policy.name, message }),
        ]
      );
    } catch (err) {
      console.error('[PolicyEngine] Failed to persist policy alert:', err);
    }
  }

  const alertPayload = {
    policyId: policy.id,
    policyName: policy.name,
    severity: policy.severity,
    title: `Policy Breached: ${policy.name}`,
    message
  };

  await NotificationService.dispatch(alertPayload, policy.channels);
}
