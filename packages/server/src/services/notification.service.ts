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
    // Placeholder for actual email sending logic (e.g. AWS SES, SendGrid)
    console.log(`[EMAIL DISPATCH] To: ${emailAddress} | Subject: [${alert.severity.toUpperCase()}] ${alert.title} | Body: ${alert.message}`);
  }
}
