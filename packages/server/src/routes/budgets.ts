import { Router } from 'express';
import { db } from '../db/client';
import { requireAuth, requireRole } from '../middleware/auth';
import { AuditService } from '../services/audit.service';
import { ProxyConfigCache } from '../proxy/proxyCache';
import { ensureCurrentMonthRecurringBudgets } from '../jobs/budget-monitor';

export const budgetsRouter = Router();

budgetsRouter.use(requireAuth);

const isOrgAdmin = (role: string) => role === 'org_owner' || role === 'org_admin';
const ALLOWED_ENFORCEMENT_MODES = ['alert', 'block'];

function normalizeMonthStart(input?: string): string | null {
  if (!input) {
    const now = new Date();
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, '0');
    return `${y}-${m}-01`;
  }
  const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(input.trim());
  if (!match) return null;
  const monthNum = Number(match[2]);
  if (monthNum < 1 || monthNum > 12) return null;
  return `${match[1]}-${match[2]}-01`;
}

async function verifyTeamBudgetWriteAccess(req: any, teamId: string): Promise<boolean> {
  const teamCheck = await db.query('SELECT 1 FROM teams WHERE id = $1 AND org_id = $2', [teamId, req.user!.orgId]);
  if ((teamCheck.rowCount ?? 0) === 0) return false;
  if (isOrgAdmin(req.user!.role)) return true;

  const leadCheck = await db.query(
    `SELECT 1 FROM team_members WHERE team_id = $1 AND user_id = $2 AND role IN ('lead', 'team_lead')`,
    [teamId, req.user!.id]
  );
  return (leadCheck.rowCount ?? 0) > 0 || req.user!.teamId === teamId;
}

// GET /api/v1/budgets
budgetsRouter.get('/', async (req, res) => {
  try {
    const monthStart = normalizeMonthStart(req.query.month as string | undefined);
    if (!monthStart) {
      return res.status(400).json({ error: 'Invalid month format. Expected YYYY-MM.' });
    }

    if (!req.query.month) {
      await ensureCurrentMonthRecurringBudgets().catch(() => {});
    }

    const params: any[] = [req.user!.orgId, monthStart];
    let query = `
      SELECT b.id, b.team_id, t.name as team_name, b.month, b.amount as budget_amount,
             b.alert_threshold_pct, b.enforcement_mode, b.recurring, b.updated_at,
             COALESCE(SUM(d.total_cost), 0) as current_spend
      FROM budgets b
      JOIN teams t ON b.team_id = t.id
      LEFT JOIN daily_team_cost d
        ON d.team_id = b.team_id
       AND date_trunc('month', d.date)::date = b.month
      WHERE t.org_id = $1 AND b.month = $2::date
    `;

    if (!isOrgAdmin(req.user!.role)) {
      params.push(req.user!.id);
      query += ` AND b.team_id IN (SELECT team_id FROM team_members WHERE user_id = $${params.length})`;
    } else if (req.query.team_id) {
      params.push(req.query.team_id);
      query += ` AND b.team_id = $${params.length}`;
    }

    query += ` GROUP BY b.id, b.team_id, t.name, b.month, b.amount, b.alert_threshold_pct, b.enforcement_mode, b.recurring, b.updated_at
               ORDER BY t.name ASC`;

    const result = await db.query(query, params);

    const now = new Date();
    const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
    const currentDay = Math.max(1, now.getUTCDate());

    const budgets = result.rows.map((row) => {
      const currentSpend = Number(row.current_spend);
      const budgetAmount = Number(row.budget_amount);
      const utilizationPct = budgetAmount > 0 ? (currentSpend / budgetAmount) * 100 : 0;
      const forecastedSpend = (currentSpend / currentDay) * daysInMonth;
      const forecastPct = budgetAmount > 0 ? (forecastedSpend / budgetAmount) * 100 : 0;

      return {
        ...row,
        current_spend: Number(currentSpend.toFixed(2)),
        budget_amount: Number(budgetAmount.toFixed(2)),
        utilization_pct: Number(utilizationPct.toFixed(1)),
        forecasted_spend: Number(forecastedSpend.toFixed(2)),
        forecast_percentage: Number(forecastPct.toFixed(1)),
      };
    });

    res.json({ data: { budgets, month: monthStart }, error: null, meta: {} });
  } catch (err) {
    console.error('Error fetching budgets:', err);
    res.status(500).json({ error: 'Failed to fetch budgets' });
  }
});

// POST /api/v1/budgets (upsert monthly budget for a team)
budgetsRouter.post('/', requireRole(['org_owner', 'org_admin', 'team_lead']), async (req, res) => {
  try {
    const {
      team_id,
      amount,
      alert_threshold_pct = 80,
      enforcement_mode = 'alert',
      recurring = true,
      month,
    } = req.body;

    if (!team_id) {
      return res.status(400).json({ error: 'team_id is required' });
    }

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ error: 'amount must be a positive number' });
    }

    const numericThreshold = Number(alert_threshold_pct);
    if (!Number.isFinite(numericThreshold) || numericThreshold < 1 || numericThreshold > 100) {
      return res.status(400).json({ error: 'alert_threshold_pct must be between 1 and 100' });
    }

    if (!ALLOWED_ENFORCEMENT_MODES.includes(enforcement_mode)) {
      return res.status(400).json({ error: `enforcement_mode must be one of: ${ALLOWED_ENFORCEMENT_MODES.join(', ')}` });
    }

    const monthStart = normalizeMonthStart(month);
    if (!monthStart) {
      return res.status(400).json({ error: 'Invalid month format. Expected YYYY-MM.' });
    }

    const hasAccess = await verifyTeamBudgetWriteAccess(req, team_id);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const result = await db.query(
      `INSERT INTO budgets (team_id, month, amount, alert_threshold_pct, enforcement_mode, recurring)
       VALUES ($1, $2::date, $3, $4, $5, $6)
       ON CONFLICT (team_id, month)
       DO UPDATE SET
         amount = EXCLUDED.amount,
         alert_threshold_pct = EXCLUDED.alert_threshold_pct,
         enforcement_mode = EXCLUDED.enforcement_mode,
         recurring = EXCLUDED.recurring,
         updated_at = now()
       RETURNING *`,
      [team_id, monthStart, numericAmount.toFixed(2), Math.round(numericThreshold), enforcement_mode, Boolean(recurring)]
    );

    await ProxyConfigCache.invalidateTeamBudget(team_id);

    await AuditService.log(
      req.user!.orgId,
      req.user!.id,
      'budget_upserted',
      'budget',
      result.rows[0].id,
      {
        team_id,
        month: monthStart,
        amount: numericAmount,
        alert_threshold_pct: Math.round(numericThreshold),
        enforcement_mode,
      }
    );

    res.status(200).json({ data: result.rows[0], error: null, meta: {} });
  } catch (err) {
    console.error('Error upserting budget:', err);
    res.status(500).json({ error: 'Failed to save budget' });
  }
});

// DELETE /api/v1/budgets/:id
budgetsRouter.delete('/:id', requireRole(['org_owner', 'org_admin', 'team_lead']), async (req, res) => {
  try {
    const budgetRes = await db.query(
      `SELECT b.id, b.team_id, b.month, b.amount, t.org_id
       FROM budgets b
       JOIN teams t ON b.team_id = t.id
       WHERE b.id = $1`,
      [req.params.id]
    );

    if (budgetRes.rows.length === 0 || budgetRes.rows[0].org_id !== req.user!.orgId) {
      return res.status(404).json({ error: 'Budget not found' });
    }

    const budget = budgetRes.rows[0];
    const hasAccess = await verifyTeamBudgetWriteAccess(req, budget.team_id);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    await db.query('DELETE FROM budgets WHERE id = $1', [req.params.id]);
    await ProxyConfigCache.invalidateTeamBudget(budget.team_id);

    await AuditService.log(
      req.user!.orgId,
      req.user!.id,
      'budget_deleted',
      'budget',
      budget.id,
      { team_id: budget.team_id, month: budget.month, amount: budget.amount }
    );

    res.json({ data: { message: 'Budget deleted' }, error: null, meta: {} });
  } catch (err) {
    console.error('Error deleting budget:', err);
    res.status(500).json({ error: 'Failed to delete budget' });
  }
});
