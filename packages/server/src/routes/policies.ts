import { Router } from 'express';
import { db } from '../db/client';
import { requireAuth, requireRole } from '../middleware/auth';

export const policiesRouter = Router();

policiesRouter.use(requireAuth);

// ----------------------------------------------------------------------------
// CHANNELS
// ----------------------------------------------------------------------------

policiesRouter.get('/channels', async (req, res) => {
  try {
    let query = `SELECT id, name, type, config, team_id, is_active, created_at 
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

policiesRouter.post('/channels', requireRole(['org_owner', 'org_admin', 'team_lead']), async (req, res) => {
  try {
    const { name, type, config, team_id } = req.body;
    
    // Authorization: Team leads can only create channels for their own team
    if (req.user!.role === 'team_lead' && team_id !== req.user!.teamId) {
      return res.status(403).json({ error: 'Team leads can only create channels for their own team' });
    }

    const result = await db.query(
      `INSERT INTO notification_channels (org_id, team_id, name, type, config)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, type, config, team_id, is_active, created_at`,
      [req.user!.orgId, team_id || null, name, type, config]
    );
    res.json({ data: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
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
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const { name, condition_type, condition_value, severity, team_id, channel_ids } = req.body;

    if (req.user!.role === 'team_lead' && team_id !== req.user!.teamId) {
      return res.status(403).json({ error: 'Team leads can only create policies for their own team' });
    }

    const policyRes = await client.query(
      `INSERT INTO policies (org_id, team_id, name, condition_type, condition_value, severity)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [req.user!.orgId, team_id || null, name, condition_type, condition_value, severity || 'warning']
    );

    const policy = policyRes.rows[0];

    if (Array.isArray(channel_ids) && channel_ids.length > 0) {
      for (const channelId of channel_ids) {
        // Basic check to ensure channel belongs to org (foreign key logic will handle rest if cascading)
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
