import { Router } from 'express';
import { db } from '../db/client';
import { requireAuth, requireRole } from '../middleware/auth';
import { AuditService } from '../services/audit.service';

export const orgRouter = Router();

orgRouter.use(requireAuth);

// Get Org and Users
orgRouter.get('/settings', requireRole(['org_owner', 'org_admin']), async (req, res) => {
  try {
    const orgRes = await db.query(
      'SELECT id, name, slug FROM organizations WHERE id = $1',
      [req.user!.orgId]
    );

    const usersRes = await db.query(
      'SELECT id, name, email, role, created_at FROM users WHERE org_id = $1',
      [req.user!.orgId]
    );

    res.json({ 
      data: {
        organization: orgRes.rows[0],
        users: usersRes.rows
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

const ALLOWED_ROLES = ['org_owner', 'org_admin', 'team_lead', 'team_member'];

// Update User Role
orgRouter.put('/users/:id/role', requireRole(['org_admin', 'org_owner']), async (req, res) => {
  try {
    const { role } = req.body;
    if (!role || !ALLOWED_ROLES.includes(role)) {
      return res.status(400).json({ error: `Invalid role. Must be one of: ${ALLOWED_ROLES.join(', ')}` });
    }

    // Prevent org_admin from promoting anyone to org_owner or modifying an existing org_owner
    if (req.user!.role === 'org_admin') {
      if (role === 'org_owner') {
        return res.status(403).json({ error: 'Only org_owner can assign the org_owner role' });
      }
      const targetUser = await db.query('SELECT role FROM users WHERE id = $1 AND org_id = $2', [req.params.id, req.user!.orgId]);
      if (targetUser.rows.length === 0) {
        return res.status(404).json({ error: 'User not found in organization' });
      }
      if (targetUser.rows[0].role === 'org_owner') {
        return res.status(403).json({ error: 'org_admin cannot modify org_owner' });
      }
    }

    const updateRes = await db.query(
      'UPDATE users SET role = $1 WHERE id = $2 AND org_id = $3 RETURNING id',
      [role, req.params.id, req.user!.orgId]
    );
    if (updateRes.rowCount === 0) {
      return res.status(404).json({ error: 'User not found in organization' });
    }

    await AuditService.log(
      req.user!.orgId, 
      req.user!.id, 
      'user_role_updated', 
      'user', 
      req.params.id, 
      { new_role: role }
    );

    res.json({ data: { message: 'Role updated successfully' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get Audit Logs
orgRouter.get('/audit-logs', requireRole(['org_admin', 'org_owner']), async (req, res) => {
  try {
    const result = await db.query(
      `SELECT a.id, a.action, a.target_type, a.target_id, a.metadata, a.created_at, u.name as actor_name, u.email as actor_email
       FROM audit_logs a
       LEFT JOIN users u ON a.actor_id = u.id
       WHERE a.org_id = $1
       ORDER BY a.created_at DESC
       LIMIT 100`,
      [req.user!.orgId]
    );
    res.json({ data: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});
