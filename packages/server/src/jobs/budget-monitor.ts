import cron from 'node-cron';
import { db } from '../db/client';
import { AlertingService } from '../services/alerting.service';
import { withDistributedLock } from '../utils/distributedLock';

/**
 * Rolls over the latest recurring budget for any team that doesn't yet have a budget row
 * for the current UTC calendar month. Safe and idempotent via ON CONFLICT DO NOTHING.
 */
export async function ensureCurrentMonthRecurringBudgets(): Promise<void> {
  await db.query(`
    INSERT INTO budgets (team_id, month, amount, alert_threshold_pct, enforcement_mode, recurring)
    SELECT DISTINCT ON (b.team_id)
      b.team_id,
      date_trunc('month', now())::date,
      b.amount,
      b.alert_threshold_pct,
      b.enforcement_mode,
      true
    FROM budgets b
    WHERE b.recurring = true
      AND b.month < date_trunc('month', now())::date
      AND NOT EXISTS (
        SELECT 1 FROM budgets cur
        WHERE cur.team_id = b.team_id
          AND cur.month = date_trunc('month', now())::date
      )
    ORDER BY b.team_id, b.month DESC
    ON CONFLICT (team_id, month) DO NOTHING
  `);
}

/**
 * Runs hourly (and rolls over recurring budgets on startup).
 * Checks team spending against their monthly budgets.
 * Emits warnings at the configured threshold (default 80%) and critical alerts at 100%.
 */
export const startBudgetMonitor = () => {
  ensureCurrentMonthRecurringBudgets().catch((err) =>
    console.error('[Job:BudgetMonitor] Initial recurring rollover failed:', err)
  );
  const task = cron.schedule('0 * * * *', async () => {
    try {
      await withDistributedLock('cron:budget-monitor', 15 * 60 * 1000, async () => {
        console.log('[Job:BudgetMonitor] Running budget checks...');
        await ensureCurrentMonthRecurringBudgets();
        await runBudgetCheck();
      });
    } catch (err) {
      console.error('[Job:BudgetMonitor] Error running budget checks:', err);
    }
  });
  return () => task.stop();
};

async function runBudgetCheck() {
  const query = `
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

  const result = await db.query(query);
  const budgets = result.rows;

  for (const b of budgets) {
    const spend = parseFloat(b.current_spend);
    const amount = parseFloat(b.budget_amount);
    const thresholdPct = parseInt(b.alert_threshold_pct, 10);

    if (!Number.isFinite(amount) || amount <= 0) continue;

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
