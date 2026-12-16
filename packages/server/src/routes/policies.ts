import { Router } from 'express';
import crypto from 'crypto';
import { db } from '../db/client';
import { requireAuth, requireRole, requireVerifiedEmail } from '../middleware/auth';
import { NotificationService } from '../services/notification.service';

export const policiesRouter = Router();

policiesRouter.use(requireAuth);

// ----------------------------------------------------------------------------
// CHANNELS
// ----------------------------------------------------------------------------

policiesRouter.get('/channels', async (req, res) => {
  try {
    let query = `SELECT id, name, type, config, team_id, is_active, (signing_secret IS NOT NULL) as has_signing_secret, created_at 
                 FROM notification_channels 
                 WHERE org_id = $1`;
    let params: any[] = [req.user!.orgId];

    if (req.user!.role === 'team_lead' || req.user!.role === 'team_member') {
      query += ` AND team_id IN (SELECT team_id FROM team_members WHERE user_id = $2)`;
      params.push(req.user!.id);
    }
    const result = await db.query(query, params);
    res.json({ data: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

policiesRouter.post('/channels', requireRole(['org_owner', 'org_admin', 'team_lead']), requireVerifiedEmail, async (req, res) => {
  try {
    const { name, type, config, team_id } = req.body;
    if (!name || !type || !config) {
      return res.status(400).json({ error: 'name, type, and config are required' });
    }
    if (!['slack', 'discord', 'webhook', 'email'].includes(type)) {
      return res.status(400).json({ error: 'Invalid channel type. Supported: slack, discord, webhook, email' });
    }

    // Authorization: Team leads can only create channels for their own team
    if (req.user!.role === 'team_lead' && (!team_id || team_id !== req.user!.teamId)) {
      return res.status(403).json({ error: 'Team leads can only create channels for their own team' });
    }

    if (team_id) {
      const teamCheck = await db.query('SELECT 1 FROM teams WHERE id = $1 AND org_id = $2', [team_id, req.user!.orgId]);
      if (teamCheck.rowCount === 0) {
        return res.status(404).json({ error: 'Team not found in organization' });
      }
    }

    const signingSecret = type === 'webhook' ? `whsec_${crypto.randomBytes(24).toString('hex')}` : null;

    const result = await db.query(
      `INSERT INTO notification_channels (org_id, team_id, name, type, config, signing_secret)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, type, config, team_id, is_active, created_at`,
      [req.user!.orgId, team_id || null, name, type, config, signingSecret]
    );
    res.json({
      data: {
        ...result.rows[0],
        ...(signingSecret ? { signing_secret: signingSecret } : {}),
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

policiesRouter.post('/channels/:id/test', requireRole(['org_owner', 'org_admin', 'team_lead']), requireVerifiedEmail, async (req, res) => {
  try {
    let query = `SELECT id, name, type, config, team_id, is_active, signing_secret
                 FROM notification_channels
                 WHERE id = $1 AND org_id = $2`;
    const params: any[] = [req.params.id, req.user!.orgId];
    if (req.user!.role === 'team_lead') {
      query += ' AND team_id = $3';
      params.push(req.user!.teamId);
    }

    const result = await db.query(query, params);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Notification channel not found' });
    }

    await NotificationService.sendTest(result.rows[0]);
    res.json({ data: { message: 'Test notification delivered successfully' } });
  } catch (err: any) {
    res.status(502).json({ error: err?.message || 'Failed to deliver test notification' });
  }
});

policiesRouter.delete('/channels/:id', requireRole(['org_owner', 'org_admin', 'team_lead']), async (req, res) => {
  try {
    const channelId = req.params.id;
    // For team leads, ensure the channel belongs to their team
    let query = 'DELETE FROM notification_channels WHERE id = $1 AND org_id = $2';
    const params: any[] = [channelId, req.user!.orgId];
    
    if (req.user!.role === 'team_lead') {
      query += ' AND team_id = $3';
      params.push(req.user!.teamId);
    }
    
    await db.query(query, params);
    res.json({ data: { message: 'Deleted successfully' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ----------------------------------------------------------------------------
// POLICIES
// ----------------------------------------------------------------------------

policiesRouter.get('/', async (req, res) => {
  try {
    // Fetch policies and their attached channels
    let query = `SELECT p.id, p.name, p.condition_type, p.condition_value, p.severity, p.team_id, p.is_active, p.created_at,
              COALESCE(
                jsonb_agg(
                  jsonb_build_object('id', c.id, 'name', c.name, 'type', c.type)
                ) FILTER (WHERE c.id IS NOT NULL), '[]'
              ) as channels
       FROM policies p
       LEFT JOIN policy_channels pc ON p.id = pc.policy_id
       LEFT JOIN notification_channels c ON pc.channel_id = c.id
       WHERE p.org_id = $1`;
    
    let params: any[] = [req.user!.orgId];

    if (req.user!.role === 'team_lead' || req.user!.role === 'team_member') {
      query += ` AND p.team_id IN (SELECT team_id FROM team_members WHERE user_id = $2)`;
      params.push(req.user!.id);
    }
    
    query += ` GROUP BY p.id ORDER BY p.created_at DESC`;
    const result = await db.query(query, params);
    res.json({ data: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

policiesRouter.post('/', requireRole(['org_owner', 'org_admin', 'team_lead']), async (req, res) => {
  const { name, condition_type, condition_value, severity, team_id, channel_ids } = req.body;

  if (!name || !condition_type || !condition_value) {
    return res.status(400).json({ error: 'name, condition_type, and condition_value are required' });
  }

  if (req.user!.role === 'team_lead' && (!team_id || team_id !== req.user!.teamId)) {
    return res.status(403).json({ error: 'Team leads can only create policies for their own team' });
  }

  const client = await db.getClient();
  try {
    await client.query('BEGIN');

    if (team_id) {
      const teamCheck = await client.query('SELECT 1 FROM teams WHERE id = $1 AND org_id = $2', [team_id, req.user!.orgId]);
      if (teamCheck.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Team not found in organization' });
      }
    }

    const policyRes = await client.query(
      `INSERT INTO policies (org_id, team_id, name, condition_type, condition_value, severity)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [req.user!.orgId, team_id || null, name, condition_type, condition_value, severity || 'warning']
    );

    const policy = policyRes.rows[0];

    if (Array.isArray(channel_ids) && channel_ids.length > 0) {
      // Verify every channel belongs to this organization before attaching
      const validChannelsRes = await client.query(
        `SELECT id FROM notification_channels WHERE id = ANY($1::uuid[]) AND org_id = $2`,
        [channel_ids, req.user!.orgId]
      );
      if (validChannelsRes.rows.length !== channel_ids.length) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'One or more notification channels do not belong to your organization' });
      }

      for (const channelId of channel_ids) {
        await client.query(
          `INSERT INTO policy_channels (policy_id, channel_id) VALUES ($1, $2)`,
          [policy.id, channelId]
        );
      }
    }

    await client.query('COMMIT');
    res.json({ data: policy });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

policiesRouter.delete('/:id', requireRole(['org_owner', 'org_admin', 'team_lead']), async (req, res) => {
  try {
    const policyId = req.params.id;
    let query = 'DELETE FROM policies WHERE id = $1 AND org_id = $2';
    const params: any[] = [policyId, req.user!.orgId];
    
    if (req.user!.role === 'team_lead') {
      query += ' AND team_id = $3';
      params.push(req.user!.teamId);
    }
    
    await db.query(query, params);
    res.json({ data: { message: 'Deleted successfully' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});
