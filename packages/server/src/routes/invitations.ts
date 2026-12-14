import { Router } from 'express';
import { InvitationService } from '../services/invitation.service';
import { requireAuth, requireRole } from '../middleware/auth';
import { db } from '../db/client';
import { setRefreshCookie } from './auth';

export const invitationsRouter = Router();

const INVITABLE_ROLES = ['org_admin', 'team_lead', 'team_member'];

// POST /api/v1/invites - Create invite (org_admin or org_owner required)
invitationsRouter.post('/', requireAuth, requireRole(['org_admin', 'org_owner']), async (req, res) => {
  try {
    const { email, role, team_id } = req.body;
    if (!email || !role) {
      return res.status(400).json({ error: { message: 'email and role are required' } });
    }
    if (!INVITABLE_ROLES.includes(role)) {
      return res.status(400).json({ error: { message: `Invalid role. Must be one of: ${INVITABLE_ROLES.join(', ')}` } });
    }
    if (team_id) {
      const teamCheck = await db.query('SELECT 1 FROM teams WHERE id = $1 AND org_id = $2', [team_id, req.user!.orgId]);
      if (teamCheck.rowCount === 0) {
        return res.status(404).json({ error: { message: 'Team not found in organization' } });
      }
    }
    const token = await InvitationService.createInvitation(req.user!.orgId, email, role, team_id);
    // Return token in dev mode so we can test the UI link
    res.json({ data: { message: 'Invitation sent', token }, error: null, meta: {} });
  } catch (err: any) {
    res.status(500).json({ error: { message: err.message } });
  }
});

// GET /api/v1/invites/:token - Validate invite token
invitationsRouter.get('/:token', async (req, res) => {
  try {
    const invite = await InvitationService.validateToken(req.params.token);
    res.json({ data: invite, error: null, meta: {} });
  } catch (err: any) {
    res.status(400).json({ error: { message: err.message } });
  }
});

// POST /api/v1/invites/:token/accept - Accept invite and register
invitationsRouter.post('/:token/accept', async (req, res) => {
  try {
    const { name, password } = req.body;
    if (!name || !password) {
      return res.status(400).json({ error: { message: 'name and password are required' } });
    }
    const { token, refreshToken, user } = await InvitationService.acceptInvitation(req.params.token, name, password);
    setRefreshCookie(res, refreshToken);
    res.json({ data: { token, user }, error: null, meta: {} });
  } catch (err: any) {
    res.status(400).json({ error: { message: err.message } });
  }
});
