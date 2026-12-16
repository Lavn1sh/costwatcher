import express, { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth';
import { BillingService } from '../billing/billingService';
import { isBillingEnabled } from '../billing/plans';
import { verifyStripeWebhookSignature } from '../billing/stripeClient';

export const billingWebhookRouter = Router();
export const billingRouter = Router();

const checkoutSchema = z.object({
  planTier: z.enum(['pro', 'enterprise']),
});

// POST /api/v1/billing/webhook — mounted with raw body parser BEFORE express.json()
billingWebhookRouter.post('/', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!webhookSecret) {
    return res.status(400).json({ error: 'Stripe webhook secret is not configured.' });
  }

  const sigHeader = req.header('stripe-signature');
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body || ''), 'utf8');

  if (!verifyStripeWebhookSignature(rawBody, sigHeader, webhookSecret)) {
    return res.status(400).json({ error: 'Invalid Stripe webhook signature.' });
  }

  try {
    const event = JSON.parse(rawBody.toString('utf8'));
    await BillingService.handleStripeWebhookEvent(event);
    res.json({ received: true });
  } catch (err) {
    console.error('[BillingWebhook] Failed to process Stripe event:', err);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// Authenticated Billing API routes
billingRouter.use(requireAuth);

// GET /api/v1/billing/status
billingRouter.get('/status', async (req, res) => {
  try {
    const status = await BillingService.getOrgBillingStatus(req.user!.orgId);
    res.json({ data: status });
  } catch (err) {
    console.error('[Billing] Failed to fetch billing status:', err);
    res.status(500).json({ error: 'Failed to load billing status' });
  }
});

// POST /api/v1/billing/checkout
billingRouter.post('/checkout', requireRole(['org_owner', 'org_admin']), async (req, res) => {
  if (!isBillingEnabled()) {
    return res.status(400).json({ error: 'Billing is disabled in self-hosted mode.' });
  }
  const parsed = checkoutSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'planTier must be "pro" or "enterprise".' });
  }

  try {
    const url = await BillingService.createCheckoutUrl(req.user!.orgId, req.user!.email, parsed.data.planTier);
    res.json({ data: { url } });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to create checkout session' });
  }
});

// POST /api/v1/billing/portal
billingRouter.post('/portal', requireRole(['org_owner', 'org_admin']), async (req, res) => {
  if (!isBillingEnabled()) {
    return res.status(400).json({ error: 'Billing is disabled in self-hosted mode.' });
  }
  try {
    const url = await BillingService.createPortalUrl(req.user!.orgId);
    res.json({ data: { url } });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to create billing portal session' });
  }
});
