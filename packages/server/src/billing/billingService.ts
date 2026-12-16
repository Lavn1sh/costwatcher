import { db } from '../db/client';
import {
  PLAN_CATALOG,
  PlanTier,
  isBillingEnabled,
  isStripeConfigured,
  getStripePriceIdForPlan,
  resolvePlanFromStripePriceId,
} from './plans';
import { StripeClient } from './stripeClient';

const GRACE_PERIOD_DAYS = 7;

export interface OrgBillingStatus {
  billingEnabled: boolean;
  stripeConfigured: boolean;
  planTier: PlanTier | 'self_hosted';
  status: string;
  limits: {
    monthlyRequestLimit: number | null;
    maxTeams: number | null;
    retentionDays: number | null;
  };
  usage: {
    monthlyRequests: number;
    teamCount: number;
  };
  hasStripeCustomer: boolean;
  currentPeriodEnd: string | null;
  gracePeriodEndsAt: string | null;
  plans: typeof PLAN_CATALOG;
}

export class BillingService {
  static async getOrgSubscriptionRow(orgId: string) {
    const res = await db.query('SELECT * FROM subscriptions WHERE org_id = $1', [orgId]);
    return res.rows[0] || null;
  }

  static async getOrgBillingStatus(orgId: string): Promise<OrgBillingStatus> {
    const billingEnabled = isBillingEnabled();
    const [subRow, teamCountRes, reqCountRes] = await Promise.all([
      billingEnabled ? this.getOrgSubscriptionRow(orgId) : Promise.resolve(null),
      db.query('SELECT COUNT(*)::int AS cnt FROM teams WHERE org_id = $1', [orgId]),
      db.query(
        `SELECT COALESCE(SUM(request_count), 0)::bigint AS reqs
         FROM daily_team_cost
         WHERE org_id = $1 AND date >= date_trunc('month', now())::date`,
        [orgId]
      ),
    ]);

    const teamCount = Number(teamCountRes.rows[0]?.cnt || 0);
    const monthlyRequests = Number(reqCountRes.rows[0]?.reqs || 0);

    if (!billingEnabled) {
      return {
        billingEnabled: false,
        stripeConfigured: false,
        planTier: 'self_hosted',
        status: 'active',
        limits: {
          monthlyRequestLimit: null,
          maxTeams: null,
          retentionDays: null,
        },
        usage: { monthlyRequests, teamCount },
        hasStripeCustomer: false,
        currentPeriodEnd: null,
        gracePeriodEndsAt: null,
        plans: PLAN_CATALOG,
      };
    }

    const tier: PlanTier =
      subRow?.plan_tier && subRow.plan_tier in PLAN_CATALOG ? (subRow.plan_tier as PlanTier) : 'free';
    const def = PLAN_CATALOG[tier];

    return {
      billingEnabled: true,
      stripeConfigured: isStripeConfigured(),
      planTier: tier,
      status: subRow?.status || 'active',
      limits: {
        monthlyRequestLimit:
          subRow?.monthly_request_limit !== null && subRow?.monthly_request_limit !== undefined
            ? Number(subRow.monthly_request_limit)
            : def.monthlyRequestLimit,
        maxTeams:
          subRow?.max_teams !== null && subRow?.max_teams !== undefined
            ? Number(subRow.max_teams)
            : def.maxTeams,
        retentionDays: def.retentionDays,
      },
      usage: { monthlyRequests, teamCount },
      hasStripeCustomer: Boolean(subRow?.stripe_customer_id),
      currentPeriodEnd: subRow?.current_period_end ? new Date(subRow.current_period_end).toISOString() : null,
      gracePeriodEndsAt: subRow?.grace_period_ends_at ? new Date(subRow.grace_period_ends_at).toISOString() : null,
      plans: PLAN_CATALOG,
    };
  }

  /**
   * Enforces team count quota in `cloud` mode; always allowed in `self_hosted` mode.
   */
  static async checkTeamCreationQuota(
    orgId: string
  ): Promise<{ allowed: boolean; limit: number | null; current: number; planTier: string }> {
    if (!isBillingEnabled()) {
      return { allowed: true, limit: null, current: 0, planTier: 'self_hosted' };
    }

    const status = await this.getOrgBillingStatus(orgId);
    const limit = status.limits.maxTeams;
    if (limit === null) {
      return { allowed: true, limit: null, current: status.usage.teamCount, planTier: status.planTier };
    }
    return {
      allowed: status.usage.teamCount < limit,
      limit,
      current: status.usage.teamCount,
      planTier: status.planTier,
    };
  }

  static async createCheckoutUrl(orgId: string, customerEmail: string, planTier: 'pro' | 'enterprise'): Promise<string> {
    if (!isStripeConfigured()) {
      throw new Error('Stripe billing is not configured on this instance.');
    }

    const priceId = getStripePriceIdForPlan(planTier);
    if (!priceId) {
      throw new Error(`Stripe price ID for plan '${planTier}' is not configured.`);
    }

    const sub = await this.getOrgSubscriptionRow(orgId);
    const frontendBase = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');

    const session = await StripeClient.createCheckoutSession({
      orgId,
      planTier,
      priceId,
      customerId: sub?.stripe_customer_id || null,
      customerEmail,
      successUrl: `${frontendBase}/settings?billing=success`,
      cancelUrl: `${frontendBase}/settings?billing=canceled`,
    });

    return session.url;
  }

  static async createPortalUrl(orgId: string): Promise<string> {
    if (!isStripeConfigured()) {
      throw new Error('Stripe billing is not configured on this instance.');
    }

    const sub = await this.getOrgSubscriptionRow(orgId);
    if (!sub?.stripe_customer_id) {
      throw new Error('No active Stripe customer found for this organization.');
    }

    const frontendBase = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
    const session = await StripeClient.createBillingPortalSession({
      customerId: sub.stripe_customer_id,
      returnUrl: `${frontendBase}/settings`,
    });

    return session.url;
  }

  /**
   * Processes verified Stripe webhook events idempotently.
   * Failed invoices activate a 7-day grace period instead of abruptly blocking live LLM proxy traffic.
   */
  static async handleStripeWebhookEvent(event: { type: string; data?: { object?: any } }): Promise<void> {
    const obj = event.data?.object;
    if (!obj) return;

    switch (event.type) {
      case 'checkout.session.completed': {
        const orgId = obj.metadata?.org_id || obj.client_reference_id;
        if (!orgId) return;
        const planTier: PlanTier =
          obj.metadata?.plan_tier === 'enterprise' ? 'enterprise' : 'pro';
        await db.query(
          `INSERT INTO subscriptions (org_id, stripe_customer_id, stripe_subscription_id, plan_tier, status, grace_period_ends_at, updated_at)
           VALUES ($1, $2, $3, $4, 'active', NULL, now())
           ON CONFLICT (org_id) DO UPDATE SET
             stripe_customer_id = COALESCE(EXCLUDED.stripe_customer_id, subscriptions.stripe_customer_id),
             stripe_subscription_id = COALESCE(EXCLUDED.stripe_subscription_id, subscriptions.stripe_subscription_id),
             plan_tier = EXCLUDED.plan_tier,
             status = 'active',
             grace_period_ends_at = NULL,
             updated_at = now()`,
          [orgId, obj.customer || null, obj.subscription || null, planTier]
        );
        return;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const orgId = obj.metadata?.org_id || null;
        const stripeSubId = obj.id || null;
        const stripeCustomerId = obj.customer || null;
        const priceId = obj.items?.data?.[0]?.price?.id || null;
        const planTier =
          obj.metadata?.plan_tier && obj.metadata.plan_tier in PLAN_CATALOG
            ? (obj.metadata.plan_tier as PlanTier)
            : resolvePlanFromStripePriceId(priceId);
        const status = obj.status || 'active';
        const periodEnd = obj.current_period_end ? new Date(obj.current_period_end * 1000) : null;
        const clearGrace = status === 'active' || status === 'trialing';

        if (orgId) {
          await db.query(
            `INSERT INTO subscriptions (org_id, stripe_customer_id, stripe_subscription_id, plan_tier, status, current_period_end, grace_period_ends_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, NULL, now())
             ON CONFLICT (org_id) DO UPDATE SET
               stripe_customer_id = COALESCE(EXCLUDED.stripe_customer_id, subscriptions.stripe_customer_id),
               stripe_subscription_id = COALESCE(EXCLUDED.stripe_subscription_id, subscriptions.stripe_subscription_id),
               plan_tier = EXCLUDED.plan_tier,
               status = EXCLUDED.status,
               current_period_end = EXCLUDED.current_period_end,
               grace_period_ends_at = CASE WHEN $7 THEN NULL ELSE subscriptions.grace_period_ends_at END,
               updated_at = now()`,
            [orgId, stripeCustomerId, stripeSubId, planTier, status, periodEnd, clearGrace]
          );
        } else if (stripeCustomerId || stripeSubId) {
          await db.query(
            `UPDATE subscriptions
             SET plan_tier = $1,
                 status = $2,
                 current_period_end = $3,
                 grace_period_ends_at = CASE WHEN $4 THEN NULL ELSE grace_period_ends_at END,
                 updated_at = now()
             WHERE stripe_subscription_id = $5 OR stripe_customer_id = $6`,
            [planTier, status, periodEnd, clearGrace, stripeSubId, stripeCustomerId]
          );
        }
        return;
      }

      case 'invoice.payment_failed': {
        const stripeCustomerId = obj.customer || null;
        const stripeSubId = obj.subscription || null;
        if (!stripeCustomerId && !stripeSubId) return;
        const graceUntil = new Date(Date.now() + GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000);
        await db.query(
          `UPDATE subscriptions
           SET status = 'past_due',
               grace_period_ends_at = COALESCE(grace_period_ends_at, $1),
               updated_at = now()
           WHERE stripe_subscription_id = $2 OR stripe_customer_id = $3`,
          [graceUntil, stripeSubId, stripeCustomerId]
        );
        return;
      }

      case 'customer.subscription.deleted': {
        const stripeCustomerId = obj.customer || null;
        const stripeSubId = obj.id || null;
        if (!stripeCustomerId && !stripeSubId) return;
        await db.query(
          `UPDATE subscriptions
           SET plan_tier = 'free',
               status = 'canceled',
               stripe_subscription_id = NULL,
               grace_period_ends_at = NULL,
               updated_at = now()
           WHERE stripe_subscription_id = $1 OR stripe_customer_id = $2`,
          [stripeSubId, stripeCustomerId]
        );
        return;
      }
    }
  }
}
