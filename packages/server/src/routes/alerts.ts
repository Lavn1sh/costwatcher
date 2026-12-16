import { Router } from 'express';
import { AlertingService } from '../services/alerting.service';
import { requireAuth, requireRole, requireVerifiedEmail } from '../middleware/auth';
import { db } from '../db/client';

const router = Router();
router.use(requireAuth);

const isOrgAdmin = (role: string) => role === 'org_owner' || role === 'org_admin';

// Helper to check org + team isolation for alerts
const checkAlertAccess = async (req: any, alertId: string) => {
  const result = await db.query('SELECT org_id, team_id FROM alerts WHERE id = $1', [alertId]);
  if (result.rows.length === 0) return false;

  const alert = result.rows[0];
  if (alert.org_id !== req.user.orgId) return false;

  if (isOrgAdmin(req.user.role)) return true;

  const memberRes = await db.query(
    'SELECT 1 FROM team_members WHERE team_id = $1 AND user_id = $2',
    [alert.team_id, req.user.id]
  );
  return (memberRes.rowCount ?? 0) > 0 || alert.team_id === req.user.teamId;
};

// GET /api/v1/alerts
router.get('/', async (req, res) => {
  try {
    const orgId = req.user!.orgId;
    const teamId = req.query.teamId as string | undefined;

    // Force team isolation for non-admins (scoped via team_members, never leaking org-wide)
    const alerts = isOrgAdmin(req.user!.role)
      ? await AlertingService.getAlerts(orgId, teamId)
      : await AlertingService.getAlerts(orgId, undefined, req.user!.id);

    res.json({ data: alerts, meta: {} });
  } catch (error) {
    console.error('Error fetching alerts:', error);
    res.status(500).json({ error: 'Failed to fetch alerts' });
  }
});

// POST /api/v1/alerts/:id/acknowledge
router.post('/:id/acknowledge', requireRole(['org_owner', 'org_admin', 'team_lead']), async (req, res) => {
  try {
    const { id } = req.params;

    const hasAccess = await checkAlertAccess(req, id);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const alert = await AlertingService.acknowledgeAlert(id, req.user!.orgId);
    if (!alert) {
      return res.status(404).json({ error: 'Alert not found or already acknowledged' });
    }

    res.json({ data: alert, meta: {} });
  } catch (error) {
    console.error('Error acknowledging alert:', error);
    res.status(500).json({ error: 'Failed to acknowledge alert' });
  }
});

// POST /api/v1/alerts/:id/resolve
router.post('/:id/resolve', requireRole(['org_owner', 'org_admin', 'team_lead']), async (req, res) => {
  try {
    const { id } = req.params;

    const hasAccess = await checkAlertAccess(req, id);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const alert = await AlertingService.resolveAlert(id, req.user!.orgId);
    if (!alert) {
      return res.status(404).json({ error: 'Alert not found or already resolved' });
    }

    res.json({ data: alert, meta: {} });
  } catch (error) {
    console.error('Error resolving alert:', error);
    res.status(500).json({ error: 'Failed to resolve alert' });
  }
});

// POST /api/v1/alerts/:id/notify — Push alert directly to connected Slack/Discord/Webhook/Email channels
router.post('/:id/notify', requireRole(['org_owner', 'org_admin', 'team_lead']), requireVerifiedEmail, async (req, res) => {
  try {
    const { id } = req.params;

    const hasAccess = await checkAlertAccess(req, id);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const stats = await AlertingService.notifyAlertById(id, req.user!.orgId);
    if (!stats) {
      return res.status(404).json({ error: 'Alert not found' });
    }

    if (stats.totalChannels === 0) {
      return res.status(400).json({
        error: 'No active Slack, Discord, Webhook, or Email channels connected yet. Add one under Policies & Channels.',
      });
    }

    if (stats.sent === 0 && stats.failed > 0) {
      return res.status(502).json({
        error: 'Failed to deliver alert to connected channels. Verify your webhook URLs or SMTP settings.',
      });
    }

    res.json({
      data: {
        message: `Delivered alert to ${stats.sent} channel${stats.sent === 1 ? '' : 's'}${stats.failed > 0 ? ` (${stats.failed} failed)` : ''}.`,
        ...stats,
      },
      meta: {},
    });
  } catch (error) {
    console.error('Error dispatching alert:', error);
    res.status(500).json({ error: 'Failed to send alert notification' });
  }
});

export default router;
