import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'http';
import { AddressInfo } from 'net';
import { createApp } from '../../src/app';
import { db } from '../../src/db/client';
import { initIngestionWorker, closeIngestionQueue, connection as redisConnection } from '../../src/jobs/queue';
import { RealtimeService } from '../../src/services/realtime.service';

async function waitFor<T>(fn: () => Promise<T | null>, timeoutMs = 6000, intervalMs = 150): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val !== null) return val;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error('Timed out waiting for async condition');
}

describe('End-to-End Integration Suite (Postgres + Redis + Proxy + BullMQ)', () => {
  let appServer: http.Server;
  let mockUpstream: http.Server;
  let baseUrl: string;
  let mockUpstreamUrl: string;

  beforeAll(async () => {
    process.env.DEPLOYMENT_MODE = 'self_hosted';
    process.env.SIGNUP_MODE = 'first_org_only';
    process.env.ALLOW_PRIVATE_PROVIDER_URLS = 'true';

    // Clean operational data row-by-row (never TRUNCATE organizations CASCADE, which would
    // also truncate child FK table pricing_rules including global org_id IS NULL defaults!)
    await db.query('DELETE FROM audit_logs');
    await db.query('DELETE FROM alerts');
    await db.query('DELETE FROM policy_channels');
    await db.query('DELETE FROM policies');
    await db.query('DELETE FROM notification_channels');
    await db.query('DELETE FROM budgets');
    await db.query('DELETE FROM daily_tag_cost');
    await db.query('DELETE FROM daily_team_cost');
    await db.query('DELETE FROM cost_records');
    await db.query('DELETE FROM usage_events');
    await db.query('DELETE FROM api_keys');
    await db.query('DELETE FROM projects');
    await db.query('DELETE FROM provider_keys');
    await db.query('DELETE FROM team_members');
    await db.query('DELETE FROM teams');
    await db.query('DELETE FROM invitations');
    await db.query('DELETE FROM email_verification_tokens');
    await db.query('DELETE FROM password_reset_tokens');
    await db.query('DELETE FROM refresh_tokens');
    await db.query('DELETE FROM pricing_rules WHERE org_id IS NOT NULL');
    await db.query('DELETE FROM subscriptions');
    await db.query('DELETE FROM users');
    await db.query('DELETE FROM organizations');
    await redisConnection.flushdb();

    // Start mock OpenAI upstream server
    mockUpstream = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'x-request-id': `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-int-1',
            model: 'gpt-4o-mini',
            choices: [{ index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 },
          })
        );
      });
    });

    await new Promise<void>((resolve) => mockUpstream.listen(0, '127.0.0.1', resolve));
    const mockPort = (mockUpstream.address() as AddressInfo).port;
    mockUpstreamUrl = `http://127.0.0.1:${mockPort}/v1`;

    // Start CostWatcher Express app + BullMQ worker
    initIngestionWorker();
    const app = createApp({ enableHttpLogging: false, enableRateLimiting: false, serveStaticFrontend: false });
    appServer = http.createServer(app);
    await new Promise<void>((resolve) => appServer.listen(0, '127.0.0.1', resolve));
    const appPort = (appServer.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${appPort}`;
  });

  afterAll(async () => {
    if (appServer?.listening) {
      await new Promise<void>((resolve) => appServer.close(() => resolve()));
    }
    if (mockUpstream?.listening) {
      await new Promise<void>((resolve) => mockUpstream.close(() => resolve()));
    }
    await RealtimeService.close();
    await closeIngestionQueue();
    await db.close();
  });

  it('serves /health, /ready, /metrics, and baseline security headers', async () => {
    const healthRes = await fetch(`${baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(healthRes.headers.get('x-frame-options')).toBe('DENY');
    expect(healthRes.headers.get('x-powered-by')).toBeNull();

    const readyRes = await fetch(`${baseUrl}/ready`);
    expect(readyRes.status).toBe(200);
    const readyBody = await readyRes.json();
    expect(readyBody.status).toBe('ready');
    expect(readyBody.checks).toEqual({ postgres: 'ok', redis: 'ok' });

    const metricsRes = await fetch(`${baseUrl}/metrics`);
    expect(metricsRes.status).toBe(200);
    const metricsText = await metricsRes.text();
    expect(metricsText).toContain('costwatcher_process_uptime_seconds');
  });

  it('enforces SIGNUP_MODE=first_org_only, rotates refresh cookies, isolates tenants, and prices proxied requests accurately', async () => {
    // 1. Fresh install reports needsInitialSetup=true
    const cfg1 = await fetch(`${baseUrl}/api/v1/auth/config`).then((r) => r.json());
    expect(cfg1.data.needsInitialSetup).toBe(true);
    expect(cfg1.data.signupAllowed).toBe(true);

    // 2. Register Org A (owner + auto-created General team)
    const regA = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alice Owner',
        email: 'alice@orga.test',
        password: 'password123',
        orgName: 'Org A',
      }),
    });
    expect(regA.status).toBe(201);
    const refreshCookieA = regA.headers.get('set-cookie')?.split(';')[0] || '';
    expect(refreshCookieA).toContain('cw_refresh=');
    const regAData = await regA.json();
    const tokenA = regAData.data.token as string;
    const teamAId = regAData.data.user.teamId as string;
    expect(teamAId).toBeTruthy();

    // 3. Subsequent signup is blocked in first_org_only mode
    const cfg2 = await fetch(`${baseUrl}/api/v1/auth/config`).then((r) => r.json());
    expect(cfg2.data.needsInitialSetup).toBe(false);
    expect(cfg2.data.signupAllowed).toBe(false);

    const blockedReg = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bob Intruder',
        email: 'bob@orgb.test',
        password: 'password123',
        orgName: 'Org B',
      }),
    });
    expect(blockedReg.status).toBe(403);

    // 4. Refresh cookie rotation + replay rejection
    const refreshRes = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: refreshCookieA },
    });
    expect(refreshRes.status).toBe(200);
    const replayRes = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: refreshCookieA },
    });
    expect(replayRes.status).toBe(401);

    // 5. Register Org B with SIGNUP_MODE=open to verify strict multi-tenant isolation
    process.env.SIGNUP_MODE = 'open';
    const regB = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bob Owner',
        email: 'bob@orgb.test',
        password: 'password123',
        orgName: 'Org B',
      }),
    });
    expect(regB.status).toBe(201);
    const tokenB = (await regB.json()).data.token as string;

    // 6. Org-scoped pricing override: global defaults are read-only (403); org override is isolated
    const rulesARes = await fetch(`${baseUrl}/api/v1/pricing-rules`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    }).then((r) => r.json());
    const globalRule = rulesARes.data.rules.find((r: any) => !r.is_override);
    expect(globalRule).toBeTruthy();

    const mutateGlobal = await fetch(`${baseUrl}/api/v1/pricing-rules/${globalRule.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(mutateGlobal.status).toBe(403);

    const createOverride = await fetch(`${baseUrl}/api/v1/pricing-rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        provider: 'openai',
        model: 'gpt-4o-mini',
        input_price_per_million: 10,
        output_price_per_million: 20,
      }),
    });
    expect(createOverride.status).toBe(201);
    const overrideRule = (await createOverride.json()).data;
    expect(overrideRule.is_override).toBe(true);

    // Org B must not see Org A's pricing override or Org A's team keys
    const rulesBRes = await fetch(`${baseUrl}/api/v1/pricing-rules`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    }).then((r) => r.json());
    expect(rulesBRes.data.rules.some((r: any) => r.id === overrideRule.id)).toBe(false);

    const crossTenantKeys = await fetch(`${baseUrl}/api/v1/teams/${teamAId}/keys`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect([403, 404]).toContain(crossTenantKeys.status);

    // 7. Connect mock OpenAI provider + issue team API key for Org A
    const provRes = await fetch(`${baseUrl}/api/v1/providers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        provider: 'openai',
        api_key: 'sk-mock-upstream-key',
        custom_base_url: mockUpstreamUrl,
      }),
    });
    expect([200, 201]).toContain(provRes.status);

    const keyRes = await fetch(`${baseUrl}/api/v1/teams/${teamAId}/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ label: 'Integration Key' }),
    });
    expect([200, 201]).toContain(keyRes.status);
    const rawProxyKey = (await keyRes.json()).data.rawKey as string;
    expect(rawProxyKey.startsWith('cw_')).toBe(true);

    // 8. Send real proxied request through /proxy/openai/v1/chat/completions
    const proxyRes = await fetch(`${baseUrl}/proxy/openai/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CostWatcher-Key': rawProxyKey,
        'X-CostWatcher-Tag-env': 'ci',
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: 'ping' }],
      }),
    });
    expect(proxyRes.status).toBe(200);
    const proxyJson = await proxyRes.json();
    expect(proxyJson.choices[0].message.content).toBe('pong');

    // 9. Wait for BullMQ ingestion to persist usage_events + Org A overridden cost ($0.01 + $0.01 = $0.02)
    const loggedEvent = await waitFor(async () => {
      const res = await fetch(`${baseUrl}/api/v1/dashboard/usage-events?range=this_month`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      }).then((r) => r.json());
      return res.data?.events?.length > 0 ? res.data.events[0] : null;
    });

    expect(loggedEvent.model).toBe('gpt-4o-mini');
    expect(Number(loggedEvent.input_units)).toBe(1000);
    expect(Number(loggedEvent.output_units)).toBe(500);
    expect(Number(loggedEvent.total_cost)).toBeCloseTo(0.02, 4);

    // 10. Tag rollup reflects env=ci, and Org B sees zero events
    const tagsA = await fetch(`${baseUrl}/api/v1/dashboard/tags?range=this_month`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    }).then((r) => r.json());
    expect(tagsA.data.tags.some((t: any) => t.tag_key === 'env' && t.tag_value === 'ci')).toBe(true);

    const eventsB = await fetch(`${baseUrl}/api/v1/dashboard/usage-events?range=this_month`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    }).then((r) => r.json());
    expect(eventsB.data.events).toHaveLength(0);
  });
});
