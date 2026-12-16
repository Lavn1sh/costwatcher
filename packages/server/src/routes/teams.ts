import { Router } from 'express';
import { db } from '../db/client';
import { requireAuth, requireRole, requireVerifiedEmail } from '../middleware/auth';
import crypto from 'crypto';
import { AuditService } from '../services/audit.service';
import { KeyResolver } from '../proxy/keyResolver';
import { ProxyConfigCache } from '../proxy/proxyCache';
import { BillingService } from '../billing/billingService';

export const teamsRouter = Router();

teamsRouter.use(requireAuth);

const isOrgAdmin = (role: string) => role === 'org_owner' || role === 'org_admin';

async function verifyTeamInOrg(teamId: string, orgId: string): Promise<boolean> {
  const res = await db.query('SELECT 1 FROM teams WHERE id = $1 AND org_id = $2', [teamId, orgId]);
  return (res.rowCount ?? 0) > 0;
}

async function verifyTeamMemberAccess(req: any, teamId: string, requireLead = false): Promise<boolean> {
  const inOrg = await verifyTeamInOrg(teamId, req.user!.orgId);
  if (!inOrg) return false;
  if (isOrgAdmin(req.user!.role)) return true;

  if (requireLead) {
    const leadCheck = await db.query(
      `SELECT 1 FROM team_members WHERE team_id = $1 AND user_id = $2 AND role IN ('lead', 'team_lead')`,
      [teamId, req.user!.id]
    );
    return (leadCheck.rowCount ?? 0) > 0 || req.user!.teamId === teamId;
  }

  const accessCheck = await db.query(
    'SELECT 1 FROM team_members WHERE team_id = $1 AND user_id = $2',
    [teamId, req.user!.id]
  );
  return (accessCheck.rowCount ?? 0) > 0;
}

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

    const quota = await BillingService.checkTeamCreationQuota(req.user!.orgId);
    if (!quota.allowed) {
      return res.status(402).json({
        error: `Team limit reached for your ${quota.planTier} plan (${quota.current}/${quota.limit}). Upgrade your plan under Settings → Billing to add more teams.`,
      });
    }
    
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
    if (!(await verifyTeamMemberAccess(req, req.params.id, true))) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { cache_enabled, cache_ttl_seconds } = req.body;
    const ttl = Number(cache_ttl_seconds);
    if (typeof cache_enabled !== 'boolean' || !Number.isFinite(ttl) || ttl < 1 || ttl > 86400 * 30) {
      return res.status(400).json({ error: 'Invalid cache settings' });
    }
    
    await db.query(
      'UPDATE teams SET cache_enabled = $1, cache_ttl_seconds = $2 WHERE id = $3 AND org_id = $4',
      [cache_enabled, Math.floor(ttl), req.params.id, req.user!.orgId]
    );
    await ProxyConfigCache.invalidateTeamCacheSettings(req.params.id);
    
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

// List projects for team
teamsRouter.get('/:id/projects', async (req, res) => {
  try {
    if (!(await verifyTeamMemberAccess(req, req.params.id, false))) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const result = await db.query(
      'SELECT id, team_id, name, slug, created_at FROM projects WHERE team_id = $1 ORDER BY name ASC',
      [req.params.id]
    );
    res.json({ data: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Create project for team
teamsRouter.post('/:id/projects', requireRole(['org_owner', 'org_admin', 'team_lead']), async (req, res) => {
  try {
    if (!(await verifyTeamMemberAccess(req, req.params.id, true))) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const slug = (typeof req.body.slug === 'string' && req.body.slug.trim())
      ? req.body.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-')
      : name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

    if (!name || !slug) {
      return res.status(400).json({ error: 'Valid project name is required' });
    }

    const result = await db.query(
      'INSERT INTO projects (team_id, name, slug) VALUES ($1, $2, $3) RETURNING id, team_id, name, slug, created_at',
      [req.params.id, name, slug]
    );

    await AuditService.log(req.user!.orgId, req.user!.id, 'project_created', 'project', result.rows[0].id, {
      team_id: req.params.id,
      name,
      slug,
    });

    res.status(201).json({ data: result.rows[0] });
  } catch (err: any) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A project with this slug already exists in this team' });
    }
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Delete project for team
teamsRouter.delete('/:id/projects/:projectId', requireRole(['org_owner', 'org_admin', 'team_lead']), async (req, res) => {
  try {
    if (!(await verifyTeamMemberAccess(req, req.params.id, true))) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const delRes = await db.query(
      'DELETE FROM projects WHERE id = $1 AND team_id = $2 RETURNING id, name',
      [req.params.projectId, req.params.id]
    );
    if (delRes.rowCount === 0) {
      return res.status(404).json({ error: 'Project not found' });
    }
    await AuditService.log(req.user!.orgId, req.user!.id, 'project_deleted', 'project', delRes.rows[0].id, {
      team_id: req.params.id,
      name: delRes.rows[0].name,
    });
    res.json({ data: { message: 'Project deleted successfully' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// List API keys for team
teamsRouter.get('/:id/keys', async (req, res) => {
  try {
    if (!(await verifyTeamMemberAccess(req, req.params.id, false))) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const result = await db.query(
      `SELECT k.id, k.label, k.key_prefix, k.project_id, p.name as project_name,
              k.expires_at, k.allowed_models, k.rate_limit_rpm, k.last_used_at, k.created_at
       FROM api_keys k
       LEFT JOIN projects p ON k.project_id = p.id
       WHERE k.team_id = $1 AND k.is_active = true
       ORDER BY k.created_at DESC`,
      [req.params.id]
    );
    res.json({ data: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Create API key for team
teamsRouter.post('/:id/keys', requireRole(['org_owner', 'org_admin', 'team_lead']), requireVerifiedEmail, async (req, res) => {
  try {
    if (!(await verifyTeamMemberAccess(req, req.params.id, true))) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { label, project_id, expires_at, allowed_models, rate_limit_rpm } = req.body;
    if (!label) return res.status(400).json({ error: 'Missing label' });

    if (project_id) {
      const projCheck = await db.query('SELECT 1 FROM projects WHERE id = $1 AND team_id = $2', [project_id, req.params.id]);
      if ((projCheck.rowCount ?? 0) === 0) {
        return res.status(404).json({ error: 'Project not found in team' });
      }
    }

    let parsedModels: string[] | null = null;
    if (Array.isArray(allowed_models)) {
      const cleaned = allowed_models.map((m: any) => String(m).trim()).filter(Boolean);
      if (cleaned.length > 0) parsedModels = cleaned;
    }

    let parsedRpm: number | null = null;
    if (rate_limit_rpm !== undefined && rate_limit_rpm !== null && rate_limit_rpm !== '') {
      const rpm = Number(rate_limit_rpm);
      if (!Number.isFinite(rpm) || rpm < 1 || rpm > 100000) {
        return res.status(400).json({ error: 'rate_limit_rpm must be between 1 and 100000' });
      }
      parsedRpm = Math.floor(rpm);
    }

    let parsedExpiresAt: Date | null = null;
    if (expires_at) {
      const dt = new Date(expires_at);
      if (isNaN(dt.getTime())) {
        return res.status(400).json({ error: 'Invalid expires_at date' });
      }
      parsedExpiresAt = dt;
    }

    // Generate cw_ + 32 random chars
    const rawKey = 'cw_' + crypto.randomBytes(16).toString('hex');
    const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
    const keyPrefix = rawKey.substring(0, 7);

    const result = await db.query(
      `INSERT INTO api_keys (team_id, project_id, key_hash, key_prefix, label, expires_at, allowed_models, rate_limit_rpm)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, label, key_prefix, project_id, expires_at, allowed_models, rate_limit_rpm, created_at`,
      [req.params.id, project_id || null, keyHash, keyPrefix, label, parsedExpiresAt, parsedModels, parsedRpm]
    );

    await AuditService.log(
      req.user!.orgId, 
      req.user!.id, 
      'api_key_created', 
      'api_key', 
      result.rows[0].id, 
      { team_id: req.params.id, project_id: project_id || null, label, key_prefix: keyPrefix, allowed_models: parsedModels, rate_limit_rpm: parsedRpm }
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
    if (!(await verifyTeamMemberAccess(req, req.params.id, true))) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const result = await db.query(
      'DELETE FROM api_keys WHERE id = $1 AND team_id = $2 RETURNING id, label, key_hash',
      [req.params.keyId, req.params.id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'API key not found' });
    }

    await KeyResolver.invalidate(result.rows[0].key_hash);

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
    if (!(await verifyTeamMemberAccess(req, req.params.id, false))) {
      return res.status(403).json({ error: 'Forbidden' });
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
    if (!(await verifyTeamMemberAccess(req, req.params.id, true))) {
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
    if (!(await verifyTeamMemberAccess(req, req.params.id, true))) {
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
