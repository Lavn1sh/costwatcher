import * as nodemailer from 'nodemailer';

export interface AlertPayload {
  policyId?: string;
  policyName?: string;
  severity: string;
  title: string;
  message: string;
}

export class NotificationService {
  /**
   * Dispatch an alert to all channels connected to a policy.
   * If channels are provided directly, it will use those.
   */
  static async dispatch(alert: AlertPayload, channels: any[]) {
    for (const channel of channels) {
      if (!channel.is_active) continue;

      try {
        if (channel.type === 'slack') {
          await this.sendSlack(channel.config.url, alert);
        } else if (channel.type === 'webhook') {
          await this.sendWebhook(channel.config.url, alert);
        } else if (channel.type === 'email') {
          await this.sendEmail(channel.config.email, alert);
        }
      } catch (err) {
        console.error(`Failed to send alert to channel ${channel.name} (${channel.type}):`, err);
      }
    }
  }

  private static async sendSlack(webhookUrl: string, alert: AlertPayload) {
    if (!webhookUrl) return;

    let color = '#36a64f'; // info
    if (alert.severity === 'warning') color = '#f59e0b';
    if (alert.severity === 'critical') color = '#ef4444';

    const payload = {
      text: `*${alert.title}*`,
      attachments: [
        {
          color,
          fields: [
            { title: 'Severity', value: alert.severity.toUpperCase(), short: true },
            { title: 'Policy', value: alert.policyName || 'N/A', short: true },
            { title: 'Message', value: alert.message, short: false },
          ]
        }
      ]
    };

    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  }

  private static async sendWebhook(webhookUrl: string, alert: AlertPayload) {
    if (!webhookUrl) return;
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(alert)
    });
  }

  private static async sendEmail(emailAddress: string, alert: AlertPayload) {
    if (!emailAddress) return;
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
      console.warn(`[NotificationService] SMTP not configured; skipping email to ${emailAddress} (${alert.title})`);
      return;
    }

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    await transporter.sendMail({
      from: process.env.ALERT_FROM_EMAIL || 'alerts@costwatcher.local',
      to: emailAddress,
      subject: `[CostWatcher ${alert.severity.toUpperCase()}] ${alert.title}`,
      text: `${alert.message}\n\nPolicy: ${alert.policyName || 'N/A'}`,
    });
  }
}
