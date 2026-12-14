import { db } from '../db/client';
import * as nodemailer from 'nodemailer';

export class AlertingService {
  /**
   * Creates an alert if one of the same type is not already open for the team.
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

    // Mock sending notifications
    await this.notifySlack(alert);
    await this.notifyEmail(alert);

    return alert;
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
    let query = `SELECT * FROM alerts WHERE org_id = $1`;
    const params: any[] = [orgId];

    if (userIdForTeamScope) {
      params.push(userIdForTeamScope);
      query += ` AND team_id IN (SELECT team_id FROM team_members WHERE user_id = $${params.length})`;
    } else if (teamId) {
      params.push(teamId);
      query += ` AND team_id = $${params.length}`;
    }

    query += ` ORDER BY created_at DESC LIMIT 50`;

    const result = await db.query(query, params);
    return result.rows;
  }

  private static async notifySlack(alert: any) {
    const webhookUrl = process.env.SLACK_WEBHOOK_URL;
    if (!webhookUrl) return;

    let color = '#36a64f'; // info
    if (alert.severity === 'warning') color = '#f59e0b';
    if (alert.severity === 'critical' || alert.severity === 'high') color = '#ef4444';

    const payload = {
      text: `*${alert.title}*`,
      attachments: [{
        color,
        fields: [
          { title: 'Severity', value: alert.severity.toUpperCase(), short: true },
          { title: 'Message', value: JSON.stringify(alert.details, null, 2), short: false }
        ]
      }]
    };

    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch (err) {
      console.error('Failed to send global Slack alert:', err);
    }
  }

  private static async notifyEmail(alert: any) {
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return;
    
    try {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS
        }
      });

      // Get org admins
      const admins = await db.query(`SELECT email FROM users WHERE org_id = $1 AND role IN ('org_owner', 'org_admin')`, [alert.org_id]);
      if (admins.rows.length === 0) return;
      const emails = admins.rows.map((r: any) => r.email).join(',');

      await transporter.sendMail({
        from: process.env.ALERT_FROM_EMAIL || 'alerts@costwatcher.local',
        to: emails,
        subject: `[CostWatcher ${alert.severity.toUpperCase()}] ${alert.title}`,
        text: `Alert Details:\n\n${JSON.stringify(alert.details, null, 2)}`
      });
    } catch (err) {
      console.error('Failed to send global Email alert:', err);
    }
  }
}
