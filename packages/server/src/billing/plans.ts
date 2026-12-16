import { getDeploymentMode } from '../config/runtime';

export type PlanTier = 'free' | 'pro' | 'enterprise';

export interface PlanDefinition {
  tier: PlanTier;
  name: string;
  monthlyPriceUsd: number | null;
  monthlyRequestLimit: number | null; // null = unlimited
  maxTeams: number | null; // null = unlimited
  retentionDays: number;
  features: string[];
}

export const PLAN_CATALOG: Record<PlanTier, PlanDefinition> = {
  free: {
    tier: 'free',
    name: 'Free',
    monthlyPriceUsd: 0,
    monthlyRequestLimit: 25_000,
    maxTeams: 2,
    retentionDays: 7,
    features: [
      'Up to 25,000 proxied requests / month',
      'Up to 2 teams',
      '7-day request log retention',
      'Budgets & anomaly detection',
    ],
  },
  pro: {
    tier: 'pro',
    name: 'Pro',
    monthlyPriceUsd: 49,
    monthlyRequestLimit: 500_000,
    maxTeams: null,
    retentionDays: 90,
    features: [
      'Up to 500,000 proxied requests / month',
      'Unlimited teams & projects',
      '90-day request log retention',
      'Slack, Discord, HMAC Webhooks & executive PDF reports',
    ],
  },
  enterprise: {
    tier: 'enterprise',
    name: 'Enterprise',
    monthlyPriceUsd: null,
    monthlyRequestLimit: null,
    maxTeams: null,
    retentionDays: 365,
    features: [
      'Unlimited proxied requests & teams',
      '365-day retention & full audit logs',
      'OIDC / SSO & custom rate limits',
      'Dedicated proxy support & SLA',
    ],
  },
};

export function isBillingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return getDeploymentMode(env) === 'cloud';
}

export function isStripeConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return isBillingEnabled(env) && Boolean(env.STRIPE_SECRET_KEY?.trim());
}

export function getStripePriceIdForPlan(
  tier: 'pro' | 'enterprise',
  env: NodeJS.ProcessEnv = process.env
): string | null {
  if (tier === 'pro') return env.STRIPE_PRICE_PRO?.trim() || null;
  if (tier === 'enterprise') return env.STRIPE_PRICE_ENTERPRISE?.trim() || null;
  return null;
}

export function resolvePlanFromStripePriceId(
  priceId?: string | null,
  env: NodeJS.ProcessEnv = process.env
): PlanTier {
  if (!priceId) return 'free';
  if (env.STRIPE_PRICE_ENTERPRISE && priceId === env.STRIPE_PRICE_ENTERPRISE.trim()) return 'enterprise';
  if (env.STRIPE_PRICE_PRO && priceId === env.STRIPE_PRICE_PRO.trim()) return 'pro';
  return 'pro';
}
