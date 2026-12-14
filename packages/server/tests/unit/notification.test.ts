import { describe, it, expect, vi, afterEach } from 'vitest';
import crypto from 'crypto';
import { NotificationService } from '../../src/services/notification.service';

describe('NotificationService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('signs webhook payloads with HMAC-SHA256 using timestamp + raw body', () => {
    const body = JSON.stringify({ title: 'Budget Alert', severity: 'critical' });
    const secret = 'whsec_test_secret_123';
    const ts = 1700000000;

    const { timestamp, signature } = NotificationService.signWebhookPayload(body, secret, ts);
    const expectedHmac = crypto
      .createHmac('sha256', secret)
      .update(`${ts}.${body}`)
      .digest('hex');

    expect(timestamp).toBe('1700000000');
    expect(signature).toBe(`t=1700000000,v1=${expectedHmac}`);
  });

  it('includes signature headers when sending a test webhook notification', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('ok', { status: 200 }));

    await NotificationService.sendTest({
      name: 'Ops Webhook',
      type: 'webhook',
      config: { url: 'https://hooks.example.com/costwatcher' },
      signing_secret: 'whsec_abc',
      is_active: true,
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://hooks.example.com/costwatcher',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          'X-CostWatcher-Timestamp': expect.any(String),
          'X-CostWatcher-Signature': expect.stringMatching(/^t=\d+,v1=[0-9a-f]{64}$/),
        }),
      })
    );
  });
});
