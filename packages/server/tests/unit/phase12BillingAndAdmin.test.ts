import { describe, it, expect, vi, afterEach } from 'vitest';
import crypto from 'crypto';
import { isBillingEnabled, isStripeConfigured, resolvePlanFromStripePriceId } from '../../src/billing/plans';
import { verifyStripeWebhookSignature } from '../../src/billing/stripeClient';
import { BillingService } from '../../src/billing/billingService';
import { isSuperAdminEmail } from '../../src/config/runtime';
import { db } from '../../src/db/client';

describe('Phase 12 — Commercial Billing, Stripe Webhooks & Platform Admin', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  it('activates billing only in cloud mode and maps Stripe price IDs cleanly', () => {
    expect(isBillingEnabled({})).toBe(false);
    expect(isStripeConfigured({ STRIPE_SECRET_KEY: 'sk_test_123' })).toBe(false);

    expect(isBillingEnabled({ DEPLOYMENT_MODE: 'cloud' })).toBe(true);
    expect(isStripeConfigured({ DEPLOYMENT_MODE: 'cloud', STRIPE_SECRET_KEY: 'sk_test_123' })).toBe(true);

    expect(
      resolvePlanFromStripePriceId('price_ent', {
        STRIPE_PRICE_PRO: 'price_pro',
        STRIPE_PRICE_ENTERPRISE: 'price_ent',
      })
    ).toBe('enterprise');
    expect(
      resolvePlanFromStripePriceId('price_pro', {
        STRIPE_PRICE_PRO: 'price_pro',
        STRIPE_PRICE_ENTERPRISE: 'price_ent',
      })
    ).toBe('pro');
  });

  it('verifies Stripe HMAC-SHA256 webhook signatures and rejects tampered or stale payloads', () => {
    const secret = 'whsec_test_stripe_secret';
    const rawBody = Buffer.from(JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' }));
    const now = Math.floor(Date.now() / 1000);
    const validSig = crypto
      .createHmac('sha256', secret)
      .update(`${now}.${rawBody.toString('utf8')}`)
      .digest('hex');

    expect(verifyStripeWebhookSignature(rawBody, `t=${now},v1=${validSig}`, secret)).toBe(true);
    expect(verifyStripeWebhookSignature(Buffer.from('{"tampered":true}'), `t=${now},v1=${validSig}`, secret)).toBe(
      false
    );

    const oldTs = now - 600;
    const staleSig = crypto
      .createHmac('sha256', secret)
      .update(`${oldTs}.${rawBody.toString('utf8')}`)
      .digest('hex');
    expect(verifyStripeWebhookSignature(rawBody, `t=${oldTs},v1=${staleSig}`, secret, 300)).toBe(false);
    expect(verifyStripeWebhookSignature(rawBody, undefined, secret)).toBe(false);
  });

  it('bypasses team quotas in self_hosted mode and enforces Free plan limits in cloud mode', async () => {
    process.env.DEPLOYMENT_MODE = 'self_hosted';
    const selfHostedQuota = await BillingService.checkTeamCreationQuota('org-1');
    expect(selfHostedQuota.allowed).toBe(true);
    expect(selfHostedQuota.planTier).toBe('self_hosted');

    process.env.DEPLOYMENT_MODE = 'cloud';
    vi.spyOn(db, 'query')
      .mockResolvedValueOnce({ rows: [] } as any) // no subscription row -> free tier (maxTeams = 2)
      .mockResolvedValueOnce({ rows: [{ cnt: 2 }] } as any) // already has 2 teams
      .mockResolvedValueOnce({ rows: [{ reqs: 500 }] } as any);

    const cloudQuota = await BillingService.checkTeamCreationQuota('org-1');
    expect(cloudQuota.allowed).toBe(false);
    expect(cloudQuota.limit).toBe(2);
    expect(cloudQuota.current).toBe(2);
  });

  it('handles Stripe checkout, invoice failure grace period, and cancellation webhooks', async () => {
    const querySpy = vi.spyOn(db, 'query').mockResolvedValue({ rows: [] } as any);

    await BillingService.handleStripeWebhookEvent({
      type: 'checkout.session.completed',
      data: {
        object: {
          metadata: { org_id: 'org-1', plan_tier: 'pro' },
          customer: 'cus_123',
          subscription: 'sub_123',
        },
      },
    });
    expect(querySpy).toHaveBeenLastCalledWith(
      expect.stringContaining('INSERT INTO subscriptions'),
      ['org-1', 'cus_123', 'sub_123', 'pro']
    );

    await BillingService.handleStripeWebhookEvent({
      type: 'invoice.payment_failed',
      data: { object: { customer: 'cus_123', subscription: 'sub_123' } },
    });
    expect(querySpy).toHaveBeenLastCalledWith(
      expect.stringContaining("SET status = 'past_due'"),
      [expect.any(Date), 'sub_123', 'cus_123']
    );

    await BillingService.handleStripeWebhookEvent({
      type: 'customer.subscription.deleted',
      data: { object: { id: 'sub_123', customer: 'cus_123' } },
    });
    expect(querySpy).toHaveBeenLastCalledWith(
      expect.stringContaining("SET plan_tier = 'free'"),
      ['sub_123', 'cus_123']
    );
  });

  it('matches SUPER_ADMIN_EMAILS case-insensitively and defaults to false when unset', () => {
    expect(isSuperAdminEmail('founder@costwatcher.dev', {})).toBe(false);
    expect(
      isSuperAdminEmail('Founder@CostWatcher.dev', {
        SUPER_ADMIN_EMAILS: 'ops@costwatcher.dev, founder@costwatcher.dev',
      })
    ).toBe(true);
    expect(
      isSuperAdminEmail('user@acme.com', {
        SUPER_ADMIN_EMAILS: 'ops@costwatcher.dev',
      })
    ).toBe(false);
  });
});
