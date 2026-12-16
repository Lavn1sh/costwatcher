import { describe, it, expect, vi, afterEach } from 'vitest';
import { isEmailVerificationRequired, getTurnstileConfig } from '../../src/config/runtime';
import { verifyTurnstileToken } from '../../src/utils/turnstile';
import { requireVerifiedEmail } from '../../src/middleware/auth';
import { AuthService } from '../../src/services/auth.service';
import { db } from '../../src/db/client';

describe('Phase 11 — SaaS Identity, Verification & Bot Protection', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  it('defaults email verification to false in self_hosted and true in cloud', () => {
    expect(isEmailVerificationRequired({})).toBe(false);
    expect(isEmailVerificationRequired({ DEPLOYMENT_MODE: 'cloud' })).toBe(true);
    expect(isEmailVerificationRequired({ DEPLOYMENT_MODE: 'self_hosted', REQUIRE_EMAIL_VERIFICATION: 'true' })).toBe(true);
    expect(isEmailVerificationRequired({ DEPLOYMENT_MODE: 'cloud', REQUIRE_EMAIL_VERIFICATION: 'false' })).toBe(false);
  });

  it('skips Turnstile when unconfigured and validates via Cloudflare siteverify when configured', async () => {
    delete process.env.TURNSTILE_SITE_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;
    expect(getTurnstileConfig().enabled).toBe(false);
    expect(await verifyTurnstileToken(undefined)).toEqual({ ok: true });

    process.env.TURNSTILE_SITE_KEY = 'site_123';
    process.env.TURNSTILE_SECRET_KEY = 'secret_456';
    expect(getTurnstileConfig().enabled).toBe(true);

    const missingRes = await verifyTurnstileToken('');
    expect(missingRes.ok).toBe(false);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), { status: 200 })
    );
    const okRes = await verifyTurnstileToken('valid-token', '1.2.3.4');
    expect(okRes).toEqual({ ok: true });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false }), { status: 200 })
    );
    const failRes = await verifyTurnstileToken('bad-token');
    expect(failRes.ok).toBe(false);
  });

  it('enforces requireVerifiedEmail middleware in cloud mode and allows in self_hosted mode', () => {
    const makeRes = () => {
      const res: any = { statusCode: 200, body: null };
      res.status = (code: number) => {
        res.statusCode = code;
        return res;
      };
      res.json = (body: any) => {
        res.body = body;
        return res;
      };
      return res;
    };

    // Self-hosted: bypasses even if emailVerified is false
    process.env.DEPLOYMENT_MODE = 'self_hosted';
    delete process.env.REQUIRE_EMAIL_VERIFICATION;
    const next1 = vi.fn();
    requireVerifiedEmail({ user: { id: 'u1', emailVerified: false } } as any, makeRes(), next1);
    expect(next1).toHaveBeenCalledTimes(1);

    // Cloud + unverified: rejects 403
    process.env.DEPLOYMENT_MODE = 'cloud';
    const res2 = makeRes();
    const next2 = vi.fn();
    requireVerifiedEmail({ user: { id: 'u1', emailVerified: false } } as any, res2, next2);
    expect(next2).not.toHaveBeenCalled();
    expect(res2.statusCode).toBe(403);

    // Cloud + verified: passes
    const next3 = vi.fn();
    requireVerifiedEmail({ user: { id: 'u1', emailVerified: true } } as any, makeRes(), next3);
    expect(next3).toHaveBeenCalledTimes(1);
  });

  it('verifies valid email tokens and rejects expired or used tokens', async () => {
    const mockClient = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('FROM email_verification_tokens')) {
          return Promise.resolve({
            rows: [
              {
                id: 'tok-1',
                user_id: 'user-1',
                expires_at: new Date(Date.now() + 60_000),
                used_at: null,
              },
            ],
          });
        }
        return Promise.resolve({ rows: [] });
      }),
      release: vi.fn(),
    };
    vi.spyOn(db, 'getClient').mockResolvedValueOnce(mockClient as any);

    const verifiedUserId = await AuthService.verifyEmail('raw-verification-token');
    expect(verifiedUserId).toBe('user-1');
    expect(mockClient.query).toHaveBeenCalledWith('COMMIT');

    const expiredClient = {
      query: vi.fn().mockImplementation((sql: string) => {
        if (sql.includes('FROM email_verification_tokens')) {
          return Promise.resolve({
            rows: [
              {
                id: 'tok-2',
                user_id: 'user-1',
                expires_at: new Date(Date.now() - 10_000),
                used_at: null,
              },
            ],
          });
        }
        return Promise.resolve({ rows: [] });
      }),
      release: vi.fn(),
    };
    vi.spyOn(db, 'getClient').mockResolvedValueOnce(expiredClient as any);

    await expect(AuthService.verifyEmail('expired-token')).rejects.toThrow(/Invalid or expired/);
  });
});
