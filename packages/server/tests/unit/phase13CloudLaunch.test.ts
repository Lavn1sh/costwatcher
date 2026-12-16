import { describe, it, expect, vi, afterEach } from 'vitest';
import http from 'http';
import crypto from 'crypto';
import { AddressInfo } from 'net';

vi.mock('../../src/jobs/queue', () => ({
  connection: { ping: vi.fn().mockResolvedValue('PONG'), call: vi.fn() },
  ingestionQueue: { add: vi.fn(), getJobCounts: vi.fn().mockResolvedValue({}) },
}));

import { getServiceRole } from '../../src/config/runtime';
import { createApp } from '../../src/app';
import { EncryptionService } from '../../src/services/encryption.service';

async function withServer(app: any, fn: (baseUrl: string) => Promise<void>) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Phase 13 — Cloud Production Split-Tier & Envelope Encryption', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  it('resolves SERVICE_ROLE defaults and explicit values cleanly', () => {
    expect(getServiceRole({})).toBe('all');
    expect(getServiceRole({ SERVICE_ROLE: 'api' })).toBe('api');
    expect(getServiceRole({ SERVICE_ROLE: 'proxy' })).toBe('proxy');
    expect(getServiceRole({ SERVICE_ROLE: 'invalid' })).toBe('all');
  });

  it('isolates routes cleanly when SERVICE_ROLE=proxy vs SERVICE_ROLE=api', async () => {
    const proxyApp = createApp({ serviceRole: 'proxy', enableHttpLogging: false, enableRateLimiting: false, serveStaticFrontend: false });
    await withServer(proxyApp, async (baseUrl) => {
      const health = await fetch(`${baseUrl}/health`);
      expect(health.status).toBe(200);

      // Management API routes are NOT mounted on proxy-only tier
      const authCfg = await fetch(`${baseUrl}/api/v1/auth/config`);
      expect(authCfg.status).toBe(404);

      // Proxy route IS mounted and enforces missing key 401
      const proxyRes = await fetch(`${baseUrl}/proxy/openai/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      expect(proxyRes.status).toBe(401);
    });

    const apiApp = createApp({ serviceRole: 'api', enableHttpLogging: false, enableRateLimiting: false, serveStaticFrontend: false });
    await withServer(apiApp, async (baseUrl) => {
      const health = await fetch(`${baseUrl}/health`);
      expect(health.status).toBe(200);

      // Proxy routes are NOT mounted on API-only tier
      const proxyRes = await fetch(`${baseUrl}/proxy/openai/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      expect(proxyRes.status).toBe(404);
    });
  });

  it('supports versioned v2 envelope ciphertext and zero-downtime ENCRYPTION_KEY_PREVIOUS fallback', () => {
    const oldKey = crypto.randomBytes(32).toString('hex');
    const newKey = crypto.randomBytes(32).toString('hex');
    const secret = 'sk-ant-cloud-envelope-secret-999';

    // Step 1: Encrypt under old key (v1 legacy format)
    process.env.ENCRYPTION_KEY = oldKey;
    delete process.env.ENCRYPTION_KEY_ID;
    delete process.env.ENCRYPTION_KEY_PREVIOUS;
    const legacyCipher = EncryptionService.encrypt(secret);
    expect(legacyCipher.split(':')).toHaveLength(3);

    // Step 2: Rotate to new key + KMS key ID while keeping old key in ENCRYPTION_KEY_PREVIOUS
    process.env.ENCRYPTION_KEY = newKey;
    process.env.ENCRYPTION_KEY_ID = 'kms-2026-q4';
    process.env.ENCRYPTION_KEY_PREVIOUS = oldKey;

    // Legacy ciphertext still decrypts with zero downtime
    expect(EncryptionService.decrypt(legacyCipher)).toBe(secret);

    // New ciphertext uses v2:<keyId>:... format and decrypts under primary key
    const v2Cipher = EncryptionService.encrypt(secret);
    expect(v2Cipher.startsWith('v2:kms-2026-q4:')).toBe(true);
    expect(v2Cipher.split(':')).toHaveLength(5);
    expect(EncryptionService.decrypt(v2Cipher)).toBe(secret);

    // Tampered v2 ciphertext is rejected by GCM auth tag
    const parts = v2Cipher.split(':');
    const lastByte = parseInt(parts[4].slice(-2), 16);
    const flipped = (lastByte ^ 0xff).toString(16).padStart(2, '0');
    parts[4] = `${parts[4].slice(0, -2)}${flipped}`;
    expect(() => EncryptionService.decrypt(parts.join(':'))).toThrow();
  });
});
