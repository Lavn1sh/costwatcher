import cron from 'node-cron';
import { db } from '../db/client';
import { AlertingService } from '../services/alerting.service';

/**
 * Runs daily at midnight.
 * Checks team spending against their monthly budgets.
 * Emits warnings at 80% and critical alerts at 100%.
 */
export const startBudgetMonitor = () => {
  cron.schedule('0 0 * * *', async () => {
    console.log('[Job:BudgetMonitor] Running budget checks...');
    try {
      await runBudgetCheck();
    } catch (err) {
      console.error('[Job:BudgetMonitor] Error running budget checks:', err);
    }
  });
};

async function runBudgetCheck() {
  // Get all budgets for the current month, and sum up the daily_team_cost for that team in the current month
  const query = `
    WITH current_month_costs AS (
      SELECT
        org_id,
        team_id,
        SUM(total_cost) as total_spend
      FROM daily_team_cost
      WHERE date_trunc('month', date) = date_trunc('month', now())
      GROUP BY org_id, team_id
    )
    SELECT
      b.org_id,
      b.team_id,
      b.amount as budget_amount,
      b.alert_threshold_pct,
      COALESCE(c.total_spend, 0) as current_spend
    FROM budgets b
    LEFT JOIN current_month_costs c ON b.team_id = c.team_id
    WHERE b.month = date_trunc('month', now())::date;
  `;

  // Wait, budgets table might not have org_id. Let's check schema.
  // Actually, budgets table only has team_id. We can join teams to get org_id.
  const correctedQuery = `
    WITH current_month_costs AS (
      SELECT
        team_id,
        SUM(total_cost) as total_spend
      FROM daily_team_cost
      WHERE date_trunc('month', date) = date_trunc('month', now())
      GROUP BY team_id
    )
    SELECT
      t.org_id,
      b.team_id,
      b.amount as budget_amount,
      b.alert_threshold_pct,
      COALESCE(c.total_spend, 0) as current_spend
    FROM budgets b
    JOIN teams t ON b.team_id = t.id
    LEFT JOIN current_month_costs c ON b.team_id = c.team_id
    WHERE b.month = date_trunc('month', now())::date;
  `;

  const result = await db.query(correctedQuery);
  const budgets = result.rows;

  for (const b of budgets) {
    const spend = parseFloat(b.current_spend);
    const amount = parseFloat(b.budget_amount);
    const thresholdPct = parseInt(b.alert_threshold_pct, 10);

    const usagePct = (spend / amount) * 100;

    if (usagePct >= 100) {
      await AlertingService.createAlert(
        b.org_id,
        b.team_id,
        'budget_critical',
        'critical',
        'Budget Exhausted',
        {
          budget_amount: amount,
          current_spend: spend,
          usage_percentage: usagePct.toFixed(2)
        }
      );
    } else if (usagePct >= thresholdPct) {
      await AlertingService.createAlert(
        b.org_id,
        b.team_id,
        'budget_warning',
        'medium',
        'Budget Threshold Exceeded',
        {
          budget_amount: amount,
          current_spend: spend,
          usage_percentage: usagePct.toFixed(2),
          threshold_percentage: thresholdPct
        }
      );
    }
  }
}

// Allow manual triggering
export const triggerBudgetMonitor = async () => {
  await runBudgetCheck();
};
