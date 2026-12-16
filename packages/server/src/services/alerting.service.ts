import { db } from '../db/client';
import * as nodemailer from 'nodemailer';
import { NotificationService, AlertPayload } from './notification.service';
import { shouldAllowGlobalAlertFallback } from '../config/runtime';

function formatAlertSummary(alert: any): string {
  const details = alert.details;
  if (!details) return alert.title;
  if (typeof details === 'string') return details;
  if (details.message) return details.message;
  if (alert.type === 'anomaly') {
    const cur = Number(details.current_cost || 0).toFixed(2);
    const mean = Number(details.historical_mean || 0).toFixed(2);
    return `Current ${details.interval || '15m'} spend ($${cur}) exceeded historical baseline ($${mean}) for ${details.provider_name || 'provider'}.`;
  }
  if (alert.type === 'budget_warning' || alert.type === 'budget_critical') {
    const spend = Number(details.current_spend || 0).toFixed(2);
    const budget = Number(details.budget_amount || 0).toFixed(2);
    return `Team spend is $${spend} of $${budget} (${details.usage_percentage}% used).`;
  }
  return JSON.stringify(details);
}

export class AlertingService {
  /**
   * Creates an alert if one of the same type is not already open for the team,
   * and dispatches it to all connected org/team notification channels (Slack, Discord, Webhook, Email).
   */
  static async createAlert(
    orgId: string,
    teamId: string,
    type: string,
    severity: 'low' | 'medium' | 'high' | 'critical',
    title: string,
    details: Record<string, any>
  ) {
    // Idempotency check: don't open duplicate alerts if one is already open
    const existing = await db.query(
      `SELECT id FROM alerts WHERE org_id = $1 AND team_id = $2 AND type = $3 AND status = 'open'`,
      [orgId, teamId, type]
    );

    if (existing.rows.length > 0) {
      console.log(`[AlertingService] Alert of type ${type} is already open for team ${teamId}. Skipping duplicate.`);
      return null;
    }

    // Insert new alert
    const result = await db.query(
      `INSERT INTO alerts (org_id, team_id, type, severity, status, title, details, notified_at)
       VALUES ($1, $2, $3, $4, 'open', $5, $6, now())
       RETURNING *`,
      [orgId, teamId, type, severity, title, details]
    );

    const alert = result.rows[0];

    // Dispatch to user-connected notification channels (Slack, Discord, Webhook, Email)
    const { sent } = await this.dispatchAlertChannels(alert);

    // Fall back to global environment Slack/SMTP hooks only in self-hosted mode
    // (disabled in multi-tenant cloud mode so alerts never cross organization boundaries)
    if (sent === 0 && shouldAllowGlobalAlertFallback()) {
      await this.notifySlack(alert);
      await this.notifyEmail(alert);
    }

    return alert;
  }

  /**
   * Dispatches an existing alert object to matching active org/team notification channels.
   */
  static async dispatchAlertChannels(alert: any): Promise<{ sent: number; failed: number; totalChannels: number }> {
    const [channelsRes, teamRes] = await Promise.all([
      db.query(
        `SELECT id, name, type, config, is_active, signing_secret
         FROM notification_channels
         WHERE org_id = $1 AND is_active = true AND (team_id = $2 OR team_id IS NULL)`,
        [alert.org_id, alert.team_id]
      ),
      db.query('SELECT name FROM teams WHERE id = $1', [alert.team_id]),
    ]);

    const channels = channelsRes.rows;
    if (channels.length === 0) {
      return { sent: 0, failed: 0, totalChannels: 0 };
    }

    const payload: AlertPayload = {
      severity: alert.severity,
      title: alert.title,
      message: formatAlertSummary(alert),
      teamName: teamRes.rows[0]?.name || undefined,
    };

    const result = await NotificationService.dispatch(payload, channels);
    return { ...result, totalChannels: channels.length };
  }

  /**
   * Manually push an existing alert by ID to connected channels.
   */
  static async notifyAlertById(alertId: string, orgId: string) {
    const res = await db.query('SELECT * FROM alerts WHERE id = $1 AND org_id = $2', [alertId, orgId]);
    if (res.rows.length === 0) {
      return null;
    }
    const alert = res.rows[0];
    const stats = await this.dispatchAlertChannels(alert);
    if (stats.sent > 0) {
      await db.query('UPDATE alerts SET notified_at = now() WHERE id = $1', [alertId]);
    }
    return stats;
  }

  static async acknowledgeAlert(alertId: string, orgId: string) {
    const result = await db.query(
      `UPDATE alerts SET status = 'acknowledged', acknowledged_at = now()
       WHERE id = $1 AND org_id = $2 AND status = 'open'
       RETURNING *`,
      [alertId, orgId]
    );
    return result.rows[0];
  }

  static async resolveAlert(alertId: string, orgId: string) {
    const result = await db.query(
      `UPDATE alerts SET status = 'resolved', resolved_at = now()
       WHERE id = $1 AND org_id = $2 AND status IN ('open', 'acknowledged')
       RETURNING *`,
      [alertId, orgId]
    );
    return result.rows[0];
  }

  static async getAlerts(orgId: string, teamId?: string, userIdForTeamScope?: string) {
    let query = `
      SELECT a.*, t.name as team_name
      FROM alerts a
      LEFT JOIN teams t ON a.team_id = t.id
      WHERE a.org_id = $1
    `;
    const params: any[] = [orgId];

    if (userIdForTeamScope) {
      params.push(userIdForTeamScope);
      query += ` AND a.team_id IN (SELECT team_id FROM team_members WHERE user_id = $${params.length})`;
    } else if (teamId) {
      params.push(teamId);
      query += ` AND a.team_id = $${params.length}`;
    }

    query += ` ORDER BY a.created_at DESC LIMIT 50`;

    const result = await db.query(query, params);
    return result.rows;
  }

  private static async notifySlack(alert: any) {
    const webhookUrl = process.env.SLACK_WEBHOOK_URL;
    if (!webhookUrl) return;

    await NotificationService.dispatch(
      {
        severity: alert.severity,
        title: alert.title,
        message: formatAlertSummary(alert),
      },
      [{ name: 'Global Slack', type: 'slack', config: { url: webhookUrl }, is_active: true }]
    );
  }

  private static async notifyEmail(alert: any) {
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return;

    try {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });

      const admins = await db.query(
        `SELECT email FROM users WHERE org_id = $1 AND role IN ('org_owner', 'org_admin')`,
        [alert.org_id]
      );
      if (admins.rows.length === 0) return;
      const emails = admins.rows.map((r: any) => r.email).join(',');

      await transporter.sendMail({
        from: process.env.ALERT_FROM_EMAIL || 'alerts@costwatcher.local',
        to: emails,
        subject: `[CostWatcher ${alert.severity.toUpperCase()}] ${alert.title}`,
        text: `${formatAlertSummary(alert)}\n\nDetails:\n${JSON.stringify(alert.details, null, 2)}`,
      });
    } catch (err) {
      console.error('Failed to send global Email alert:', err);
    }
  }
}
