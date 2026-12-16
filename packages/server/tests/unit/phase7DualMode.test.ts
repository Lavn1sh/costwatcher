import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  getDeploymentMode,
  getSignupMode,
  shouldAllowGlobalAlertFallback,
  parseTrustProxy,
} from '../../src/config/runtime';
import { securityHeaders } from '../../src/middleware/security';
import { PricingService } from '../../src/pricing/pricingService';
import { AuthService, SignupDisabledError } from '../../src/services/auth.service';
import { AlertingService } from '../../src/services/alerting.service';
import { db } from '../../src/db/client';

describe('Phase 7 — Runtime Config & Security Baseline', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  it('resolves deploymentMode and signupMode defaults for self_hosted vs cloud', () => {
    expect(getDeploymentMode({})).toBe('self_hosted');
    expect(getSignupMode({})).toBe('first_org_only');
    expect(shouldAllowGlobalAlertFallback({})).toBe(true);

    expect(getDeploymentMode({ DEPLOYMENT_MODE: 'cloud' })).toBe('cloud');
    expect(getSignupMode({ DEPLOYMENT_MODE: 'cloud' })).toBe('open');
    expect(shouldAllowGlobalAlertFallback({ DEPLOYMENT_MODE: 'cloud' })).toBe(false);

    expect(getSignupMode({ DEPLOYMENT_MODE: 'cloud', SIGNUP_MODE: 'closed' })).toBe('closed');
    expect(getSignupMode({ DEPLOYMENT_MODE: 'self_hosted', SIGNUP_MODE: 'open' })).toBe('open');
  });

  it('parses TRUST_PROXY cleanly across booleans, integers, subnets, and defaults', () => {
    expect(parseTrustProxy({ NODE_ENV: 'development' })).toBe(false);
    expect(parseTrustProxy({ NODE_ENV: 'production' })).toBe(1);
    expect(parseTrustProxy({ TRUST_PROXY: 'true' })).toBe(true);
    expect(parseTrustProxy({ TRUST_PROXY: 'false', NODE_ENV: 'production' })).toBe(false);
    expect(parseTrustProxy({ TRUST_PROXY: '2' })).toBe(2);
    expect(parseTrustProxy({ TRUST_PROXY: 'loopback' })).toBe('loopback');
  });

  it('applies baseline security headers and adds HSTS in production', () => {
    const headers: Record<string, string> = {};
    const res: any = {
      setHeader: (k: string, v: string) => {
        headers[k] = v;
      },
    };
    const next = vi.fn();

    process.env.NODE_ENV = 'development';
    securityHeaders({} as any, res, next);
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['Permissions-Policy']).toBe('camera=(), microphone=(), geolocation=()');
    expect(headers['Strict-Transport-Security']).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);

    process.env.NODE_ENV = 'production';
    securityHeaders({} as any, res, next);
    expect(headers['Strict-Transport-Security']).toBe('max-age=31536000; includeSubDomains');
  });

  it('prioritizes org-specific pricing overrides over global defaults in PricingService', async () => {
    const querySpy = vi.spyOn(db, 'query').mockResolvedValue({
      rows: [{ id: 'override-1', org_id: 'org-1', model: 'gpt-4o' }],
    } as any);

    const svc = new PricingService();
    const rule = await svc.getActiveRule('openai', 'gpt-4o-2024-08-06', new Date('2026-01-01'), 'org-1');

    expect(rule?.id).toBe('override-1');
    const [sql, params] = querySpy.mock.calls[0];
    expect(sql).toContain('(pr.org_id = $4 OR pr.org_id IS NULL)');
    expect(sql).toContain('ORDER BY (pr.org_id IS NOT NULL) DESC');
    expect(params?.[3]).toBe('org-1');
  });

  it('blocks public registration when SIGNUP_MODE=closed or first_org_only with existing org', async () => {
    process.env.SIGNUP_MODE = 'closed';
    await expect(
      AuthService.register('Jane', 'jane@example.com', 'password123', 'Acme')
    ).rejects.toThrow(SignupDisabledError);

    process.env.SIGNUP_MODE = 'first_org_only';
    const mockClient = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('SELECT COUNT')) return Promise.resolve({ rows: [{ cnt: 1 }] });
        return Promise.resolve({ rows: [] });
      }),
      release: vi.fn(),
    };
    vi.spyOn(db, 'getClient').mockResolvedValue(mockClient as any);

    await expect(
      AuthService.register('Jane', 'jane@example.com', 'password123', 'Second Org')
    ).rejects.toThrow(SignupDisabledError);
    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it('computes public auth config accurately for initial setup vs locked self-hosted instance', async () => {
    process.env.DEPLOYMENT_MODE = 'self_hosted';
    delete process.env.SIGNUP_MODE;

    vi.spyOn(db, 'query').mockResolvedValueOnce({ rows: [{ cnt: 0 }] } as any);
    const freshConfig = await AuthService.getPublicAuthConfig();
    expect(freshConfig).toEqual({
      deploymentMode: 'self_hosted',
      signupMode: 'first_org_only',
      signupAllowed: true,
      needsInitialSetup: true,
      ssoProviders: [],
      emailVerificationRequired: false,
      turnstileSiteKey: null,
    });

    vi.spyOn(db, 'query').mockResolvedValueOnce({ rows: [{ cnt: 1 }] } as any);
    const initializedConfig = await AuthService.getPublicAuthConfig();
    expect(initializedConfig).toEqual({
      deploymentMode: 'self_hosted',
      signupMode: 'first_org_only',
      signupAllowed: false,
      needsInitialSetup: false,
      ssoProviders: [],
      emailVerificationRequired: false,
      turnstileSiteKey: null,
    });
  });

  it('does not leak alerts to global SLACK_WEBHOOK_URL when DEPLOYMENT_MODE=cloud', async () => {
    process.env.DEPLOYMENT_MODE = 'cloud';
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/GLOBAL/FALLBACK';

    vi.spyOn(db, 'query')
      .mockResolvedValueOnce({ rows: [] } as any) // idempotency check
      .mockResolvedValueOnce({
        rows: [{ id: 'alert-1', org_id: 'org-2', team_id: 'team-2', severity: 'critical', title: 'Spike', details: {} }],
      } as any) // insert alert
      .mockResolvedValueOnce({ rows: [] } as any) // org channels (none)
      .mockResolvedValueOnce({ rows: [{ name: 'Core' }] } as any); // team name

    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await AlertingService.createAlert('org-2', 'team-2', 'anomaly', 'critical', 'Spike', { message: 'High spend' });

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
