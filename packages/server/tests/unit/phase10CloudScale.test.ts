import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../../src/jobs/queue', () => ({
  connection: {
    set: vi.fn(),
    eval: vi.fn(),
    get: vi.fn(),
    incr: vi.fn(),
    expire: vi.fn(),
  },
  ingestionQueue: { add: vi.fn() },
}));

import {
  shouldRunWorkers,
  shouldRunCronJobs,
  getOrgProxyRpmLimit,
  getIngestionWorkerConcurrency,
} from '../../src/config/runtime';
import { withDistributedLock } from '../../src/utils/distributedLock';
import { CacheService } from '../../src/services/cache.service';
import { ProxyConfigCache } from '../../src/proxy/proxyCache';
import { connection as redis } from '../../src/jobs/queue';

describe('Phase 10 — Multi-Replica Cloud Architecture & Isolation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves worker, cron, concurrency, and org RPM defaults for self_hosted vs cloud', () => {
    expect(shouldRunWorkers({})).toBe(true);
    expect(shouldRunCronJobs({})).toBe(true);
    expect(getOrgProxyRpmLimit({})).toBe(0);
    expect(getIngestionWorkerConcurrency({})).toBe(10);

    expect(shouldRunWorkers({ DEPLOYMENT_MODE: 'cloud' })).toBe(false);
    expect(shouldRunCronJobs({ DEPLOYMENT_MODE: 'cloud' })).toBe(false);
    expect(getOrgProxyRpmLimit({ DEPLOYMENT_MODE: 'cloud' })).toBe(3000);

    expect(shouldRunWorkers({ DEPLOYMENT_MODE: 'cloud', RUN_WORKERS: 'true' })).toBe(true);
    expect(shouldRunCronJobs({ DEPLOYMENT_MODE: 'self_hosted', RUN_CRON_JOBS: 'false' })).toBe(false);
    expect(getOrgProxyRpmLimit({ DEPLOYMENT_MODE: 'cloud', ORG_PROXY_RPM_LIMIT: '5000' })).toBe(5000);
    expect(getIngestionWorkerConcurrency({ INGESTION_WORKER_CONCURRENCY: '25' })).toBe(25);
  });

  it('executes locked work once and releases atomically via compare-and-delete Lua script', async () => {
    const setSpy = vi.spyOn(redis, 'set').mockResolvedValueOnce('OK' as any);
    const evalSpy = vi.spyOn(redis, 'eval').mockResolvedValueOnce(1 as any);
    const fn = vi.fn().mockResolvedValue('done');

    const outcome = await withDistributedLock('cron:test-job', 60_000, fn);

    expect(outcome).toEqual({ acquired: true, result: 'done' });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledWith('cw:lock:cron:test-job', expect.any(String), 'PX', 60_000, 'NX');
    expect(evalSpy).toHaveBeenCalledWith(expect.stringContaining('redis.call("del"'), 1, 'cw:lock:cron:test-job', expect.any(String));
  });

  it('skips execution when another replica holds the distributed lock', async () => {
    vi.spyOn(redis, 'set').mockResolvedValueOnce(null as any);
    const evalSpy = vi.spyOn(redis, 'eval');
    const fn = vi.fn();

    const outcome = await withDistributedLock('cron:test-job', 60_000, fn);

    expect(outcome).toEqual({ acquired: false });
    expect(fn).not.toHaveBeenCalled();
    expect(evalSpy).not.toHaveBeenCalled();
  });

  it('namespaces LLM prompt cache keys by org_id in Redis and hashes orgId into cache digest', async () => {
    const hashA = CacheService.generateHash({
      orgId: 'org-a',
      teamId: 'team-1',
      providerName: 'openai',
      endpoint: '/v1/chat/completions',
      body: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hello' }] },
    });
    const hashB = CacheService.generateHash({
      orgId: 'org-b',
      teamId: 'team-1',
      providerName: 'openai',
      endpoint: '/v1/chat/completions',
      body: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hello' }] },
    });
    expect(hashA).not.toBe(hashB);

    const setSpy = vi.spyOn(redis, 'set').mockResolvedValue('OK' as any);
    const getSpy = vi.spyOn(redis, 'get').mockResolvedValue(JSON.stringify({ ok: true }));

    await CacheService.set(hashA, { ok: true }, 600, 'org-a');
    expect(setSpy).toHaveBeenCalledWith(`org:org-a:cache:llm:${hashA}`, '{"ok":true}', 'EX', 600);

    const cached = await CacheService.get(hashA, 'org-a');
    expect(getSpy).toHaveBeenCalledWith(`org:org-a:cache:llm:${hashA}`);
    expect(cached).toEqual({ ok: true });
  });

  it('enforces per-organization RPM limits using org-namespaced Redis counters', async () => {
    const incrSpy = vi.spyOn(redis, 'incr').mockResolvedValueOnce(1).mockResolvedValueOnce(3001);
    const expireSpy = vi.spyOn(redis, 'expire').mockResolvedValue(1 as any);

    const okRes = await ProxyConfigCache.checkOrgRateLimit('org-1', 3000);
    expect(okRes.allowed).toBe(true);
    expect(okRes.remaining).toBe(2999);
    expect(incrSpy).toHaveBeenCalledWith(expect.stringMatching(/^org:org-1:proxy:rpm:\d+$/));
    expect(expireSpy).toHaveBeenCalledTimes(1);

    const blockedRes = await ProxyConfigCache.checkOrgRateLimit('org-1', 3000);
    expect(blockedRes.allowed).toBe(false);
    expect(blockedRes.remaining).toBe(0);
    expect(blockedRes.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });
});
