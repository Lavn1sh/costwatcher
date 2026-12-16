import { describe, it, expect, vi, afterEach } from 'vitest';
import crypto from 'crypto';

vi.mock('../../src/jobs/queue', () => ({
  connection: { ping: vi.fn().mockResolvedValue('PONG'), publish: vi.fn().mockResolvedValue(0) },
  ingestionQueue: {
    getJobCounts: vi.fn().mockResolvedValue({ waiting: 2, active: 1, failed: 0, delayed: 0 }),
  },
}));

import { shouldAutoMigrate } from '../../src/db/autoMigrate';
import { EncryptionService } from '../../src/services/encryption.service';
import { rotateProviderEncryptionKeys } from '../../src/cli/rotateEncryptionKey';
import { pruneOldUsageEvents } from '../../src/jobs/maintenance-jobs';
import { MetricsService } from '../../src/services/metrics.service';
import { ingestionQueue } from '../../src/jobs/queue';
import {
  getOidcConfig,
  getOidcPublicProviders,
  generatePkcePair,
  OidcService,
} from '../../src/services/oidc.service';
import { db } from '../../src/db/client';

describe('Phase 8 — Self-Hosted Operations & Enterprise Features', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    vi.restoreAllMocks();
    MetricsService.resetForTesting();
    process.env = { ...originalEnv };
  });

  it('resolves AUTO_MIGRATE defaults for self_hosted vs cloud', () => {
    expect(shouldAutoMigrate({})).toBe(true);
    expect(shouldAutoMigrate({ DEPLOYMENT_MODE: 'cloud' })).toBe(false);
    expect(shouldAutoMigrate({ DEPLOYMENT_MODE: 'cloud', AUTO_MIGRATE: 'true' })).toBe(true);
    expect(shouldAutoMigrate({ DEPLOYMENT_MODE: 'self_hosted', AUTO_MIGRATE: 'false' })).toBe(false);
  });

  it('rotates encrypted provider keys atomically across key changes', async () => {
    const oldKey = crypto.randomBytes(32).toString('hex');
    const newKey = crypto.randomBytes(32).toString('hex');
    const originalSecret = 'sk-proj-rotation-secret-12345';
    const initialCiphertext = EncryptionService.encryptWithKey(originalSecret, oldKey);

    let updatedCiphertext = '';
    const mockClient = {
      query: vi.fn().mockImplementation((sql: string, params?: any[]) => {
        if (sql.includes('SELECT id, provider')) {
          return Promise.resolve({
            rows: [{ id: 'conn-1', provider: 'openai', api_key_encrypted: initialCiphertext }],
          });
        }
        if (sql.startsWith('UPDATE provider_connections')) {
          updatedCiphertext = params?.[0];
          return Promise.resolve({ rowCount: 1 });
        }
        return Promise.resolve({ rows: [] });
      }),
      release: vi.fn(),
    };
    vi.spyOn(db, 'getClient').mockResolvedValue(mockClient as any);

    const summary = await rotateProviderEncryptionKeys(oldKey, newKey, false);
    expect(summary).toEqual({ total: 1, rotated: 1 });
    expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
    expect(EncryptionService.decryptWithKey(updatedCiphertext, newKey)).toBe(originalSecret);
    expect(() => EncryptionService.decryptWithKey(updatedCiphertext, oldKey)).toThrow();
  });

  it('prunes raw usage_events only when USAGE_RETENTION_DAYS > 0', async () => {
    const querySpy = vi.spyOn(db, 'query').mockResolvedValue({ rowCount: 42 } as any);

    expect(await pruneOldUsageEvents(0)).toBe(0);
    expect(querySpy).not.toHaveBeenCalled();

    const deleted = await pruneOldUsageEvents(30);
    expect(deleted).toBe(42);
    expect(querySpy).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM usage_events'), [30]);
  });

  it('renders valid Prometheus metrics with proxy counters, cache hits, latency histogram, and queue counts', async () => {
    vi.spyOn(ingestionQueue, 'getJobCounts').mockResolvedValueOnce({
      waiting: 2,
      active: 1,
      failed: 0,
      delayed: 0,
    });
    MetricsService.recordCacheResult(true);
    MetricsService.recordCacheResult(false);
    MetricsService.recordProxyRequest('openai', 200, 18);
    MetricsService.recordProxyRequest('anthropic', 502, 1200);

    const output = await MetricsService.renderPrometheusMetrics();
    expect(output).toContain('costwatcher_proxy_requests_total{provider="openai",status_class="2xx"} 1');
    expect(output).toContain('costwatcher_proxy_requests_total{provider="anthropic",status_class="5xx"} 1');
    expect(output).toContain('costwatcher_proxy_cache_total{result="hit"} 1');
    expect(output).toContain('costwatcher_proxy_cache_total{result="miss"} 1');
    expect(output).toContain('costwatcher_proxy_latency_ms_bucket{le="25"} 1');
    expect(output).toContain('costwatcher_proxy_latency_ms_count 2');
    expect(output).toContain('costwatcher_ingestion_queue_jobs{state="waiting"} 2');
  });

  it('detects OIDC configuration and generates valid S256 PKCE verifier/challenge pairs', () => {
    expect(getOidcConfig({})).toBeNull();
    expect(getOidcPublicProviders({})).toEqual([]);

    const env = {
      OIDC_ISSUER_URL: 'https://accounts.google.com/',
      OIDC_CLIENT_ID: 'cid-123',
      OIDC_CLIENT_SECRET: 'csec-456',
      OIDC_DISPLAY_NAME: 'Google Workspace',
      FRONTEND_URL: 'https://cw.example.com/',
    };
    const cfg = getOidcConfig(env);
    expect(cfg?.issuerUrl).toBe('https://accounts.google.com');
    expect(cfg?.callbackUrl).toBe('https://cw.example.com/api/v1/auth/oidc/callback');
    expect(getOidcPublicProviders(env)).toEqual([{ id: 'oidc', name: 'Google Workspace' }]);

    const { verifier, challenge } = generatePkcePair();
    const expected = crypto
      .createHash('sha256')
      .update(verifier)
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(challenge).toBe(expected);
  });

  it('rejects unknown OIDC users when auto-provisioning is disabled', async () => {
    process.env.OIDC_ISSUER_URL = 'https://idp.example.com';
    process.env.OIDC_CLIENT_ID = 'cid';
    process.env.OIDC_CLIENT_SECRET = 'csec';
    process.env.OIDC_AUTO_PROVISION = 'false';

    vi.spyOn(db, 'query').mockResolvedValueOnce({ rows: [] } as any);

    await expect(OidcService.findOrProvisionUser('newuser@example.com', 'New User')).rejects.toThrow(
      /Ask an administrator for an invite/
    );
  });
});
