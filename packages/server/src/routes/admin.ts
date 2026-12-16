import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { db } from '../db/client';
import { requireAuth } from '../middleware/auth';
import { isSuperAdminEmail, getDeploymentMode } from '../config/runtime';
import { ingestionQueue } from '../jobs/queue';
import { RealtimeService } from '../services/realtime.service';

export const adminRouter = Router();

const requireSuperAdmin = (req: Request, res: Response, next: NextFunction) => {
  if (!req.user || !isSuperAdminEmail(req.user.email)) {
    return res.status(403).json({ error: 'Forbidden: Platform super-admin privileges required.' });
  }
  next();
};

adminRouter.use(requireAuth, requireSuperAdmin);

const overridePlanSchema = z.object({
  planTier: z.enum(['free', 'pro', 'enterprise']),
  status: z.enum(['active', 'trialing', 'past_due', 'canceled']).default('active'),
  monthlyRequestLimit: z.number().int().min(0).nullable().optional(),
  maxTeams: z.number().int().min(1).nullable().optional(),
});

// GET /api/v1/admin/overview — Platform-wide multi-tenant overview & queue health
adminRouter.get('/overview', async (_req, res) => {
  try {
    const [totalsRes, orgsRes, queueCounts] = await Promise.all([
      db.readQuery(`
        SELECT
          (SELECT COUNT(*)::int FROM organizations) AS total_orgs,
          (SELECT COUNT(*)::int FROM users) AS total_users,
          (SELECT COALESCE(SUM(request_count), 0)::bigint FROM daily_team_cost WHERE date >= current_date - interval '30 days') AS requests_30d,
          (SELECT COALESCE(SUM(total_cost), 0)::numeric FROM daily_team_cost WHERE date >= current_date - interval '30 days') AS tracked_spend_30d
      `),
      db.readQuery(`
        SELECT
          o.id,
          o.name,
          o.slug,
          o.created_at,
          COALESCE(s.plan_tier, 'free') AS plan_tier,
          COALESCE(s.status, 'active') AS subscription_status,
          s.monthly_request_limit,
          s.max_teams,
          (SELECT COUNT(*)::int FROM teams t WHERE t.org_id = o.id) AS team_count,
          (SELECT COUNT(*)::int FROM users u WHERE u.org_id = o.id) AS user_count,
          COALESCE((
            SELECT SUM(d.request_count)::bigint
            FROM daily_team_cost d
            WHERE d.org_id = o.id AND d.date >= date_trunc('month', now())::date
          ), 0) AS monthly_requests,
          COALESCE((
            SELECT SUM(d.total_cost)::numeric
            FROM daily_team_cost d
            WHERE d.org_id = o.id AND d.date >= date_trunc('month', now())::date
          ), 0) AS monthly_spend
        FROM organizations o
        LEFT JOIN subscriptions s ON s.org_id = o.id
        ORDER BY monthly_requests DESC, o.created_at DESC
        LIMIT 100
      `),
      ingestionQueue
        .getJobCounts('waiting', 'active', 'failed', 'delayed')
        .catch(() => ({ waiting: 0, active: 0, failed: 0, delayed: 0 })),
    ]);

    const totals = totalsRes.rows[0] || {};
    res.json({
      data: {
        deploymentMode: getDeploymentMode(),
        totals: {
          orgs: Number(totals.total_orgs || 0),
          users: Number(totals.total_users || 0),
          requests30d: Number(totals.requests_30d || 0),
          trackedSpend30d: Number(totals.tracked_spend_30d || 0),
        },
        queue: {
          waiting: queueCounts.waiting || 0,
          active: queueCounts.active || 0,
          failed: queueCounts.failed || 0,
          delayed: queueCounts.delayed || 0,
        },
        sseClients: RealtimeService.getActiveSubscriberCount(),
        organizations: orgsRes.rows.map((r) => ({
          ...r,
          monthly_requests: Number(r.monthly_requests || 0),
          monthly_spend: Number(r.monthly_spend || 0),
        })),
      },
    });
  } catch (err) {
    console.error('[Admin] Failed to load platform overview:', err);
    res.status(500).json({ error: 'Failed to load platform overview' });
  }
});

// PATCH /api/v1/admin/orgs/:orgId/plan — Manual plan & quota override for support/enterprise deals
adminRouter.patch('/orgs/:orgId/plan', async (req, res) => {
  const parsed = overridePlanSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid plan override payload' });
  }

  try {
    const { orgId } = req.params;
    const orgCheck = await db.query('SELECT id FROM organizations WHERE id = $1', [orgId]);
    if (orgCheck.rowCount === 0) {
      return res.status(404).json({ error: 'Organization not found' });
    }

    const { planTier, status, monthlyRequestLimit = null, maxTeams = null } = parsed.data;
    const result = await db.query(
      `INSERT INTO subscriptions (org_id, plan_tier, status, monthly_request_limit, max_teams, grace_period_ends_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, NULL, now())
       ON CONFLICT (org_id) DO UPDATE SET
         plan_tier = EXCLUDED.plan_tier,
         status = EXCLUDED.status,
         monthly_request_limit = EXCLUDED.monthly_request_limit,
         max_teams = EXCLUDED.max_teams,
         grace_period_ends_at = CASE WHEN EXCLUDED.status = 'active' THEN NULL ELSE subscriptions.grace_period_ends_at END,
         updated_at = now()
       RETURNING *`,
      [orgId, planTier, status, monthlyRequestLimit, maxTeams]
    );

    res.json({ data: result.rows[0] });
  } catch (err) {
    console.error('[Admin] Failed to override org plan:', err);
    res.status(500).json({ error: 'Failed to override organization plan' });
  }
});
