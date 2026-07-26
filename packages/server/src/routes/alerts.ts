import { Router } from 'express';
import { AlertingService } from '../services/alerting.service';
import { requireAuth, requireRole } from '../middleware/auth';
import { db } from '../db/client';

const router = Router();
router.use(requireAuth);

// Helper to check team isolation for alerts
const checkAlertAccess = async (req: any, alertId: string) => {
  if (req.user.role === 'org_admin') return true;

  const result = await db.query('SELECT team_id FROM alerts WHERE id = $1', [alertId]);
  if (result.rows.length === 0) return false;

  return result.rows[0].team_id === req.user.teamId;
};

// GET /api/v1/alerts
router.get('/', async (req, res) => {
  try {
    const orgId = req.user!.orgId;
    let teamId = req.query.teamId as string | undefined;

    // Force team filtering for non-admins
    if (req.user!.role !== 'org_admin') {
      teamId = req.user!.teamId;
    }

    const alerts = await AlertingService.getAlerts(orgId, teamId);
    res.json({ data: alerts, meta: {} });
  } catch (error) {
    console.error('Error fetching alerts:', error);
    res.status(500).json({ error: 'Failed to fetch alerts' });
  }
});

// POST /api/v1/alerts/:id/acknowledge
router.post('/:id/acknowledge', requireRole(['org_admin', 'team_lead']), async (req, res) => {
  try {
    const { id } = req.params;

    const hasAccess = await checkAlertAccess(req, id);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const alert = await AlertingService.acknowledgeAlert(id);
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
router.post('/:id/resolve', requireRole(['org_admin', 'team_lead']), async (req, res) => {
  try {
    const { id } = req.params;

    const hasAccess = await checkAlertAccess(req, id);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const alert = await AlertingService.resolveAlert(id);
    if (!alert) {
      return res.status(404).json({ error: 'Alert not found or already resolved' });
    }

    res.json({ data: alert, meta: {} });
  } catch (error) {
    console.error('Error resolving alert:', error);
    res.status(500).json({ error: 'Failed to resolve alert' });
  }
});

export default router;
