import crypto from 'crypto';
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
   * Computes an HMAC-SHA256 webhook signature header (`t=<unix_sec>,v1=<hex>`).
   */
  static signWebhookPayload(rawBody: string, secret: string, timestampSec = Math.floor(Date.now() / 1000)): {
    timestamp: string;
    signature: string;
  } {
    const ts = String(timestampSec);
    const mac = crypto
      .createHmac('sha256', secret)
      .update(`${ts}.${rawBody}`)
      .digest('hex');
    return { timestamp: ts, signature: `t=${ts},v1=${mac}` };
  }

  /**
   * Dispatch an alert to all channels connected to a policy.
   */
  static async dispatch(alert: AlertPayload, channels: any[]) {
    for (const channel of channels) {
      if (!channel.is_active) continue;

      try {
        await this.deliverToChannel(channel, alert);
      } catch (err) {
        console.error(`Failed to send alert to channel ${channel.name} (${channel.type}):`, err);
      }
    }
  }

  /**
   * Send a test notification to a single channel and throw on delivery failure.
   */
  static async sendTest(channel: any): Promise<void> {
    const testAlert: AlertPayload = {
      policyName: 'CostWatcher Test Delivery',
      severity: 'info',
      title: `Test Notification — ${channel.name}`,
      message: 'This is a test alert from CostWatcher confirming your notification channel is configured correctly.',
    };
    await this.deliverToChannel(channel, testAlert);
  }

  private static async deliverToChannel(channel: any, alert: AlertPayload): Promise<void> {
    if (channel.type === 'slack') {
      await this.sendSlack(channel.config?.url, alert);
    } else if (channel.type === 'webhook') {
      await this.sendWebhook(channel.config?.url, alert, channel.signing_secret || null);
    } else if (channel.type === 'email') {
      await this.sendEmail(channel.config?.email, alert);
    }
  }

  private static async sendSlack(webhookUrl: string, alert: AlertPayload) {
    if (!webhookUrl) throw new Error('Slack webhook URL is missing');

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
          ],
        },
      ],
    };

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`Slack webhook responded with HTTP ${res.status}`);
    }
  }

  private static async sendWebhook(webhookUrl: string, alert: AlertPayload, signingSecret: string | null) {
    if (!webhookUrl) throw new Error('Webhook URL is missing');

    const rawBody = JSON.stringify(alert);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (signingSecret) {
      const { timestamp, signature } = this.signWebhookPayload(rawBody, signingSecret);
      headers['X-CostWatcher-Timestamp'] = timestamp;
      headers['X-CostWatcher-Signature'] = signature;
    }

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers,
      body: rawBody,
    });
    if (!res.ok) {
      throw new Error(`Webhook endpoint responded with HTTP ${res.status}`);
    }
  }

  private static async sendEmail(emailAddress: string, alert: AlertPayload) {
    if (!emailAddress) throw new Error('Recipient email address is missing');
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
      throw new Error('SMTP is not configured on the server (set SMTP_HOST, SMTP_USER, SMTP_PASS)');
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
