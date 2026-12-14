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

  it('formats Discord embed payloads when sending to a discord channel', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }));

    const result = await NotificationService.dispatch(
      {
        severity: 'critical',
        title: 'Budget Exhausted',
        message: 'Engineering reached 105% of monthly budget.',
        teamName: 'Engineering',
      },
      [
        {
          name: '#finops-discord',
          type: 'discord',
          config: { url: 'https://discord.com/api/webhooks/123/abc' },
          is_active: true,
        },
      ]
    );

    expect(result).toEqual({ sent: 1, failed: 0 });
    const sentBody = JSON.parse(fetchSpy.mock.calls[0][1]!.body as string);
    expect(sentBody.embeds).toHaveLength(1);
    expect(sentBody.embeds[0].title).toBe('Budget Exhausted');
    expect(sentBody.embeds[0].color).toBe(0xef4444);
  });
});
