import crypto from 'crypto';

const STRIPE_API_BASE = 'https://api.stripe.com/v1';

function getStripeSecretKey(): string {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    throw new Error('Stripe is not configured on this instance (STRIPE_SECRET_KEY is missing).');
  }
  return key;
}

async function stripePost<T>(endpoint: string, params: Record<string, string>): Promise<T> {
  const key = getStripeSecretKey();
  const res = await fetch(`${STRIPE_API_BASE}${endpoint}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(params).toString(),
  });

  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) {
    throw new Error(data?.error?.message || `Stripe API error (HTTP ${res.status})`);
  }
  return data as T;
}

/**
 * Verifies Stripe's `Stripe-Signature` header (`t=<unix>,v1=<hex>`) using HMAC-SHA256 + timingSafeEqual.
 */
export function verifyStripeWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  webhookSecret: string,
  toleranceSeconds = 300
): boolean {
  if (!signatureHeader || !webhookSecret) return false;

  const parts = signatureHeader.split(',').map((s) => s.trim());
  let timestamp = '';
  const signatures: string[] = [];

  for (const part of parts) {
    const [k, v] = part.split('=');
    if (k === 't' && v) timestamp = v;
    if (k === 'v1' && v) signatures.push(v);
  }

  if (!timestamp || signatures.length === 0) return false;
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) return false;

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > toleranceSeconds) {
    return false;
  }

  const bodyText = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  const expectedHex = crypto
    .createHmac('sha256', webhookSecret)
    .update(`${timestamp}.${bodyText}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  return signatures.some((sig) => {
    try {
      const sigBuf = Buffer.from(sig, 'hex');
      if (sigBuf.length !== expectedBuf.length) return false;
      return crypto.timingSafeEqual(sigBuf, expectedBuf);
    } catch {
      return false;
    }
  });
}

export class StripeClient {
  static async createCheckoutSession(opts: {
    orgId: string;
    planTier: 'pro' | 'enterprise';
    priceId: string;
    customerId?: string | null;
    customerEmail?: string;
    successUrl: string;
    cancelUrl: string;
  }): Promise<{ id: string; url: string }> {
    const params: Record<string, string> = {
      mode: 'subscription',
      'line_items[0][price]': opts.priceId,
      'line_items[0][quantity]': '1',
      success_url: opts.successUrl,
      cancel_url: opts.cancelUrl,
      client_reference_id: opts.orgId,
      'metadata[org_id]': opts.orgId,
      'metadata[plan_tier]': opts.planTier,
      'subscription_data[metadata][org_id]': opts.orgId,
      'subscription_data[metadata][plan_tier]': opts.planTier,
    };

    if (opts.customerId) {
      params.customer = opts.customerId;
    } else if (opts.customerEmail) {
      params.customer_email = opts.customerEmail;
    }

    return stripePost<{ id: string; url: string }>('/checkout/sessions', params);
  }

  static async createBillingPortalSession(opts: {
    customerId: string;
    returnUrl: string;
  }): Promise<{ id: string; url: string }> {
    return stripePost<{ id: string; url: string }>('/billing_portal/sessions', {
      customer: opts.customerId,
      return_url: opts.returnUrl,
    });
  }
}
