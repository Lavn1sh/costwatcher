import { db } from '../db/client';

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

  static async acknowledgeAlert(alertId: string) {
    const result = await db.query(
      `UPDATE alerts SET status = 'acknowledged', acknowledged_at = now()
       WHERE id = $1 AND status = 'open'
       RETURNING *`,
      [alertId]
    );
    return result.rows[0];
  }

  static async resolveAlert(alertId: string) {
    const result = await db.query(
      `UPDATE alerts SET status = 'resolved', resolved_at = now()
       WHERE id = $1 AND status IN ('open', 'acknowledged')
       RETURNING *`,
      [alertId]
    );
    return result.rows[0];
  }

  static async getAlerts(orgId: string, teamId?: string) {
    let query = `SELECT * FROM alerts WHERE org_id = $1`;
    const params: any[] = [orgId];

    if (teamId) {
      params.push(teamId);
      query += ` AND team_id = $2`;
    }

    query += ` ORDER BY created_at DESC LIMIT 50`;

    const result = await db.query(query, params);
    return result.rows;
  }

  private static async notifySlack(alert: any) {
    console.log('\n======================================================');
    console.log(`[SLACK WEBHOOK MOCK] -> New ${alert.severity.toUpperCase()} Alert!`);
    console.log(`Title: ${alert.title}`);
    console.log(`Details:`, JSON.stringify(alert.details, null, 2));
    console.log('======================================================\n');
  }

  private static async notifyEmail(alert: any) {
    console.log(`[EMAIL SENDGRID MOCK] -> Sent email for alert ${alert.id} to org admins.`);
  }
}
