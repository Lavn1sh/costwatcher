import { Router } from 'express';
import * as nodemailer from 'nodemailer';
import bcrypt from 'bcrypt';
import { db } from '../db/client';
import { requireAuth, requireRole } from '../middleware/auth';
import { AuditService } from '../services/audit.service';
import { connection as redisConnection, ingestionQueue } from '../jobs/queue';
import { getDeploymentMode, getSignupMode } from '../config/runtime';
import { getOidcConfig } from '../services/oidc.service';
import { RealtimeService } from '../services/realtime.service';
import { clearRefreshCookie } from './auth';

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

// Remove User from Organization
orgRouter.delete('/users/:id', requireRole(['org_admin', 'org_owner']), async (req, res) => {
  try {
    const targetId = req.params.id;
    if (targetId === req.user!.id) {
      return res.status(400).json({ error: 'You cannot remove your own account' });
    }

    const targetRes = await db.query(
      'SELECT id, email, role FROM users WHERE id = $1 AND org_id = $2',
      [targetId, req.user!.orgId]
    );
    if (targetRes.rows.length === 0) {
      return res.status(404).json({ error: 'User not found in organization' });
    }

    const target = targetRes.rows[0];
    if (req.user!.role === 'org_admin' && target.role === 'org_owner') {
      return res.status(403).json({ error: 'org_admin cannot remove an org_owner' });
    }

    if (target.role === 'org_owner') {
      const ownerCountRes = await db.query(
        `SELECT COUNT(*)::int as cnt FROM users WHERE org_id = $1 AND role = 'org_owner'`,
        [req.user!.orgId]
      );
      if ((ownerCountRes.rows[0]?.cnt || 0) <= 1) {
        return res.status(400).json({ error: 'Cannot remove the last org_owner from the organization' });
      }
    }

    await db.query('DELETE FROM users WHERE id = $1 AND org_id = $2', [targetId, req.user!.orgId]);

    await AuditService.log(req.user!.orgId, req.user!.id, 'user_removed', 'user', targetId, {
      email: target.email,
      previous_role: target.role,
    });

    res.json({ data: { message: 'User removed from organization' } });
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

// Get System Status & Diagnostics (org_owner / org_admin)
orgRouter.get('/system-status', requireRole(['org_admin', 'org_owner']), async (_req, res) => {
  try {
    const pgStart = Date.now();
    let pgOk = true;
    try {
      await db.query('SELECT 1');
    } catch {
      pgOk = false;
    }
    const pgLatencyMs = Date.now() - pgStart;

    const redisStart = Date.now();
    let redisOk = true;
    try {
      const pong = await redisConnection.ping();
      if (pong !== 'PONG') redisOk = false;
    } catch {
      redisOk = false;
    }
    const redisLatencyMs = Date.now() - redisStart;

    let queue = { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0 };
    try {
      const counts = await ingestionQueue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed');
      queue = {
        waiting: counts.waiting || 0,
        active: counts.active || 0,
        completed: counts.completed || 0,
        failed: counts.failed || 0,
        delayed: counts.delayed || 0,
      };
    } catch {
      // Redis unavailable
    }

    const oidc = getOidcConfig();
    const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
    const retentionDays = Math.max(0, Number(process.env.USAGE_RETENTION_DAYS || 0) || 0);

    res.json({
      data: {
        version: process.env.npm_package_version || '1.0.0',
        deploymentMode: getDeploymentMode(),
        signupMode: getSignupMode(),
        uptimeSeconds: Math.floor(process.uptime()),
        postgres: { ok: pgOk, latencyMs: pgLatencyMs },
        redis: { ok: redisOk, latencyMs: redisLatencyMs },
        queue,
        sseClients: RealtimeService.getActiveSubscriberCount(),
        smtp: {
          configured: smtpConfigured,
          host: smtpConfigured ? process.env.SMTP_HOST : null,
        },
        oidc: {
          configured: Boolean(oidc),
          displayName: oidc?.displayName || null,
        },
        usageRetentionDays: retentionDays,
      },
    });
  } catch (err) {
    console.error('Error fetching system status:', err);
    res.status(500).json({ error: 'Failed to load system status' });
  }
});

// Test SMTP Connectivity (org_owner / org_admin)
orgRouter.post('/system-status/test-smtp', requireRole(['org_admin', 'org_owner']), async (req, res) => {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return res.status(400).json({ error: 'SMTP is not configured (set SMTP_HOST, SMTP_USER, and SMTP_PASS).' });
  }

  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    await transporter.verify();
    await transporter.sendMail({
      from: process.env.ALERT_FROM_EMAIL || 'alerts@costwatcher.local',
      to: req.user!.email,
      subject: '[CostWatcher] SMTP Configuration Test',
      text: 'Your CostWatcher SMTP server configuration is working properly.',
    });

    res.json({ data: { message: `Test email sent to ${req.user!.email}` } });
  } catch (err: any) {
    res.status(502).json({ error: `SMTP test failed: ${err?.message || 'Unable to connect'}` });
  }
});

// GET /api/v1/org/onboarding-status — 3-step guided setup progress for new organizations
orgRouter.get('/onboarding-status', async (req, res) => {
  try {
    const orgId = req.user!.orgId;
    const [provRes, keyRes, usageRes, budgetRes, chanRes] = await Promise.all([
      db.query('SELECT EXISTS(SELECT 1 FROM provider_keys WHERE org_id = $1) AS ok', [orgId]),
      db.query(
        `SELECT EXISTS(
           SELECT 1 FROM api_keys k
           JOIN teams t ON k.team_id = t.id
           WHERE t.org_id = $1 AND k.is_active = true
         ) AS ok`,
        [orgId]
      ),
      db.query('SELECT EXISTS(SELECT 1 FROM usage_events WHERE org_id = $1) AS ok', [orgId]),
      db.query(
        `SELECT EXISTS(
           SELECT 1 FROM budgets b
           JOIN teams t ON b.team_id = t.id
           WHERE t.org_id = $1
         ) AS ok`,
        [orgId]
      ),
      db.query(
        'SELECT EXISTS(SELECT 1 FROM notification_channels WHERE org_id = $1 AND is_active = true) AS ok',
        [orgId]
      ),
    ]);

    const hasProviderKey = Boolean(provRes.rows[0]?.ok);
    const hasApiKey = Boolean(keyRes.rows[0]?.ok);
    const hasFirstRequest = Boolean(usageRes.rows[0]?.ok);
    const hasBudgetOrChannel = Boolean(budgetRes.rows[0]?.ok || chanRes.rows[0]?.ok);

    const step1 = hasProviderKey;
    const step2 = hasApiKey && hasFirstRequest;
    const step3 = hasBudgetOrChannel;
    const completedCount = [step1, step2, step3].filter(Boolean).length;

    res.json({
      data: {
        hasProviderKey,
        hasApiKey,
        hasFirstRequest,
        hasBudgetOrChannel,
        completedCount,
        totalSteps: 3,
      },
    });
  } catch (err) {
    console.error('Error fetching onboarding status:', err);
    res.status(500).json({ error: 'Failed to load onboarding status' });
  }
});

// GET /api/v1/org/export — GDPR/CCPA self-serve organization data export (org_owner only; excludes secrets & password hashes)
orgRouter.get('/export', requireRole(['org_owner']), async (req, res) => {
  try {
    const orgId = req.user!.orgId;
    const [orgRes, usersRes, teamsRes, projectsRes, keysRes, provRes, budgetsRes, policiesRes, channelsRes, alertsRes, rollupsRes, auditRes] =
      await Promise.all([
        db.query('SELECT id, name, slug, created_at FROM organizations WHERE id = $1', [orgId]),
        db.query('SELECT id, name, email, role, email_verified_at, created_at FROM users WHERE org_id = $1 ORDER BY created_at ASC', [orgId]),
        db.query('SELECT id, name, slug, cache_enabled, cache_ttl_seconds, created_at FROM teams WHERE org_id = $1 ORDER BY name ASC', [orgId]),
        db.query(
          `SELECT p.id, p.team_id, p.name, p.slug, p.created_at
           FROM projects p JOIN teams t ON p.team_id = t.id WHERE t.org_id = $1`,
          [orgId]
        ),
        db.query(
          `SELECT k.id, k.team_id, k.project_id, k.label, k.key_prefix, k.is_active, k.allowed_models, k.rate_limit_rpm, k.expires_at, k.last_used_at, k.created_at
           FROM api_keys k JOIN teams t ON k.team_id = t.id WHERE t.org_id = $1`,
          [orgId]
        ),
        db.query(
          'SELECT id, provider, team_id, custom_base_url, created_at, updated_at FROM provider_keys WHERE org_id = $1',
          [orgId]
        ),
        db.query(
          `SELECT b.id, b.team_id, b.month, b.amount, b.alert_threshold_pct, b.enforcement_mode, b.recurring
           FROM budgets b JOIN teams t ON b.team_id = t.id WHERE t.org_id = $1`,
          [orgId]
        ),
        db.query('SELECT id, team_id, name, condition_type, condition_value, severity, is_active, created_at FROM policies WHERE org_id = $1', [orgId]),
        db.query('SELECT id, team_id, name, type, is_active, created_at FROM notification_channels WHERE org_id = $1', [orgId]),
        db.query('SELECT id, team_id, type, severity, status, title, details, created_at FROM alerts WHERE org_id = $1 ORDER BY created_at DESC LIMIT 500', [orgId]),
        db.query('SELECT team_id, provider_id, model, date, total_cost, total_input_units, total_output_units, request_count, cache_hits FROM daily_team_cost WHERE org_id = $1 ORDER BY date DESC LIMIT 5000', [orgId]),
        db.query('SELECT id, actor_id, action, target_type, target_id, metadata, created_at FROM audit_logs WHERE org_id = $1 ORDER BY created_at DESC LIMIT 1000', [orgId]),
      ]);

    const org = orgRes.rows[0];
    const exportPayload = {
      exported_at: new Date().toISOString(),
      organization: org,
      users: usersRes.rows,
      teams: teamsRes.rows,
      projects: projectsRes.rows,
      api_keys: keysRes.rows,
      provider_integrations: provRes.rows,
      budgets: budgetsRes.rows,
      policies: policiesRes.rows,
      notification_channels: channelsRes.rows,
      alerts: alertsRes.rows,
      daily_team_cost: rollupsRes.rows,
      audit_logs: auditRes.rows,
    };

    const slug = org?.slug || 'organization';
    const dateStr = new Date().toISOString().split('T')[0];
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="costwatcher-export-${slug}-${dateStr}.json"`);
    res.send(JSON.stringify(exportPayload, null, 2));
  } catch (err) {
    console.error('Error exporting organization data:', err);
    res.status(500).json({ error: 'Failed to export organization data' });
  }
});

// DELETE /api/v1/org — Self-serve permanent organization deletion (org_owner only; requires password + slug confirmation)
orgRouter.delete('/', requireRole(['org_owner']), async (req, res) => {
  try {
    const { password, confirmSlug } = req.body || {};
    if (!password || !confirmSlug) {
      return res.status(400).json({ error: 'password and confirmSlug are required to delete your organization.' });
    }

    const [orgRes, ownerRes] = await Promise.all([
      db.query('SELECT id, slug FROM organizations WHERE id = $1', [req.user!.orgId]),
      db.query('SELECT id, password_hash FROM users WHERE id = $1 AND org_id = $2', [req.user!.id, req.user!.orgId]),
    ]);

    if (orgRes.rows.length === 0 || ownerRes.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found' });
    }

    if (String(confirmSlug).trim() !== orgRes.rows[0].slug) {
      return res.status(400).json({ error: 'Organization slug confirmation does not match.' });
    }

    const passwordValid = await bcrypt.compare(String(password), ownerRes.rows[0].password_hash);
    if (!passwordValid) {
      return res.status(401).json({ error: 'Incorrect password.' });
    }

    // Delete the organization (cascades teams, keys, provider_keys, budgets, alerts, policies, users, usage_events, pricing overrides)
    await db.query('DELETE FROM organizations WHERE id = $1', [req.user!.orgId]);
    clearRefreshCookie(res);

    res.json({ data: { message: 'Organization permanently deleted.' } });
  } catch (err) {
    console.error('Error deleting organization:', err);
    res.status(500).json({ error: 'Failed to delete organization' });
  }
});
