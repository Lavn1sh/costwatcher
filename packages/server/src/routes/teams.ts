import { Router } from 'express';
import { db } from '../db/client';
import { requireAuth, requireRole } from '../middleware/auth';
import crypto from 'crypto';
import { AuditService } from '../services/audit.service';

export const teamsRouter = Router();

teamsRouter.use(requireAuth);

// List teams
teamsRouter.get('/', async (req, res) => {
  try {
    let query = 'SELECT id, name, slug, cache_enabled, cache_ttl_seconds FROM teams WHERE org_id = $1';
    let params: any[] = [req.user!.orgId];

    if (req.user!.role === 'team_lead' || req.user!.role === 'team_member') {
      query += ' AND id IN (SELECT team_id FROM team_members WHERE user_id = $2)';
      params.push(req.user!.id);
    }
    
    query += ' ORDER BY name ASC';
    
    const result = await db.query(query, params);
    res.json({ data: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Create team
teamsRouter.post('/', requireRole(['org_owner', 'org_admin']), async (req, res) => {
  try {
    const { name, slug } = req.body;
    if (!name || !slug) return res.status(400).json({ error: 'Missing name or slug' });
    
    const result = await db.query(
      'INSERT INTO teams (org_id, name, slug) VALUES ($1, $2, $3) RETURNING id, name, slug',
      [req.user!.orgId, name, slug]
    );

    await AuditService.log(
      req.user!.orgId, 
      req.user!.id, 
      'team_created', 
      'team', 
      result.rows[0].id, 
      { name, slug }
    );

    res.json({ data: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Update cache settings
teamsRouter.patch('/:id/cache', requireRole(['org_owner', 'org_admin', 'team_lead']), async (req, res) => {
  try {
    if (req.user!.role === 'team_lead' && req.user!.teamId !== req.params.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { cache_enabled, cache_ttl_seconds } = req.body;
    
    await db.query(
      'UPDATE teams SET cache_enabled = $1, cache_ttl_seconds = $2 WHERE id = $3 AND org_id = $4',
      [cache_enabled, cache_ttl_seconds, req.params.id, req.user!.orgId]
    );
    
    await AuditService.log(
      req.user!.orgId, 
      req.user!.id, 
      'team_cache_updated', 
      'team', 
      req.params.id, 
      { cache_enabled, cache_ttl_seconds }
    );

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// List API keys for team
teamsRouter.get('/:id/keys', async (req, res) => {
  try {
    if (req.user!.role === 'team_lead' || req.user!.role === 'team_member') {
      const accessCheck = await db.query('SELECT 1 FROM team_members WHERE team_id = $1 AND user_id = $2', [req.params.id, req.user!.id]);
      if (accessCheck.rowCount === 0) return res.status(403).json({ error: 'Forbidden' });
    }
    const result = await db.query(
      'SELECT id, label, key_prefix, created_at FROM api_keys WHERE team_id = $1 ORDER BY created_at DESC',
      [req.params.id]
    );
    res.json({ data: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Create API key for team
teamsRouter.post('/:id/keys', requireRole(['org_owner', 'org_admin', 'team_lead']), async (req, res) => {
  try {
    if (req.user!.role === 'team_lead' && req.user!.teamId !== req.params.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { label } = req.body;
    if (!label) return res.status(400).json({ error: 'Missing label' });

    // Generate cw_ + 32 random chars
    const rawKey = 'cw_' + crypto.randomBytes(16).toString('hex');
    const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
    const keyPrefix = rawKey.substring(0, 7);

    const result = await db.query(
      'INSERT INTO api_keys (team_id, key_hash, key_prefix, label) VALUES ($1, $2, $3, $4) RETURNING id, label, key_prefix, created_at',
      [req.params.id, keyHash, keyPrefix, label]
    );

    await AuditService.log(
      req.user!.orgId, 
      req.user!.id, 
      'api_key_created', 
      'api_key', 
      result.rows[0].id, 
      { team_id: req.params.id, label, key_prefix: keyPrefix }
    );

    res.json({ 
      data: { 
        ...result.rows[0], 
        rawKey // only returned once!
      } 
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Delete API key for team
teamsRouter.delete('/:id/keys/:keyId', requireRole(['org_owner', 'org_admin', 'team_lead']), async (req, res) => {
  try {
    if (req.user!.role === 'team_lead' && req.user!.teamId !== req.params.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const result = await db.query(
      'DELETE FROM api_keys WHERE id = $1 AND team_id = $2 RETURNING id, label',
      [req.params.keyId, req.params.id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'API key not found' });
    }

    await AuditService.log(
      req.user!.orgId, 
      req.user!.id, 
      'api_key_deleted', 
      'api_key', 
      result.rows[0].id, 
      { team_id: req.params.id, label: result.rows[0].label }
    );

    res.json({ data: { message: 'API key deleted successfully' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get team members
teamsRouter.get('/:id/members', async (req, res) => {
  try {
    if (req.user!.role === 'team_lead' || req.user!.role === 'team_member') {
      const accessCheck = await db.query('SELECT 1 FROM team_members WHERE team_id = $1 AND user_id = $2', [req.params.id, req.user!.id]);
      if (accessCheck.rowCount === 0) return res.status(403).json({ error: 'Forbidden' });
    }
    const result = await db.query(
      `SELECT tm.user_id, tm.role, u.name, u.email 
       FROM team_members tm
       JOIN users u ON u.id = tm.user_id
       WHERE tm.team_id = $1 AND u.org_id = $2`,
      [req.params.id, req.user!.orgId]
    );
    res.json({ data: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Add team member
teamsRouter.post('/:id/members', requireRole(['org_admin', 'org_owner', 'team_lead']), async (req, res) => {
  try {
    // If team_lead, they can only add to their own team
    if (req.user!.role === 'team_lead' && req.user!.teamId !== req.params.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { user_id, role } = req.body;
    if (!user_id || !role) return res.status(400).json({ error: 'Missing user_id or role' });

    // Validate user belongs to org
    const userCheck = await db.query('SELECT id FROM users WHERE id = $1 AND org_id = $2', [user_id, req.user!.orgId]);
    if (userCheck.rows.length === 0) {
      return res.status(404).json({ error: 'User not found in organization' });
    }

    await db.query(
      `INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (team_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [req.params.id, user_id, role]
    );

    await AuditService.log(
      req.user!.orgId, 
      req.user!.id, 
      'team_member_added', 
      'team_member', 
      user_id, 
      { team_id: req.params.id, role }
    );

    res.json({ data: { message: 'Member added successfully' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Remove team member
teamsRouter.delete('/:id/members/:userId', requireRole(['org_admin', 'org_owner', 'team_lead']), async (req, res) => {
  try {
    if (req.user!.role === 'team_lead' && req.user!.teamId !== req.params.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    await db.query(
      'DELETE FROM team_members WHERE team_id = $1 AND user_id = $2',
      [req.params.id, req.params.userId]
    );

    await AuditService.log(
      req.user!.orgId, 
      req.user!.id, 
      'team_member_removed', 
      'team_member', 
      req.params.userId, 
      { team_id: req.params.id }
    );

    res.json({ data: { message: 'Member removed successfully' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});
