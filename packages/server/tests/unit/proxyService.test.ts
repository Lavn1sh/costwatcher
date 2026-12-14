import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ProxyService } from '../../src/proxy/proxyService';
import { ProxyConfigCache } from '../../src/proxy/proxyCache';
import { EncryptionService } from '../../src/services/encryption.service';
import { CacheService } from '../../src/services/cache.service';
import { ingestionQueue } from '../../src/jobs/queue';

function createMockReq(overrides: Partial<any> = {}) {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-costwatcher-key': 'cw_test_key',
    ...(overrides.headers || {}),
  };
  return {
    method: 'POST',
    path: '/openai/chat/completions',
    originalUrl: '/proxy/openai/chat/completions',
    headers,
    body: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }] },
    header(name: string) {
      return headers[name.toLowerCase()];
    },
    ...overrides,
  };
}

function createMockRes() {
  const headers: Record<string, string> = {};
  return {
    statusCode: 200,
    headers,
    headersSent: false,
    body: null as any,
    chunks: [] as Uint8Array[],
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = v;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      this.headersSent = true;
      return this;
    },
    send(payload: any) {
      this.body = payload;
      this.headersSent = true;
      return this;
    },
    write(chunk: Uint8Array) {
      this.chunks.push(chunk);
    },
    end() {
      this.headersSent = true;
    },
  };
}

describe('ProxyService', () => {
  const resolvedKey = { id: 'key-1', org_id: 'org-1', team_id: 'team-1', project_id: null };
  let fetchSpy: any;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(ProxyConfigCache, 'getTeamBudgetState').mockResolvedValue({
      hasBudget: false,
      budget: 0,
      spend: 0,
      enforcementMode: 'alert',
    });
    vi.spyOn(ProxyConfigCache, 'getTeamCacheSettings').mockResolvedValue({
      cacheEnabled: false,
      cacheTtlSeconds: 3600,
    });
    vi.spyOn(ProxyConfigCache, 'getEncryptedProviderKey').mockResolvedValue(
      EncryptionService.encrypt('sk-real-provider-key')
    );
    vi.spyOn(ingestionQueue, 'add').mockResolvedValue({} as any);
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns 401 when X-CostWatcher-Key header is missing', async () => {
    const resolver = { resolveKey: vi.fn() } as any;
    const proxy = new ProxyService(resolver);
    const req = createMockReq({ headers: { 'x-costwatcher-key': '' } });
    const res = createMockRes();

    await proxy.handleRequest(req as any, res as any, 'openai');

    expect(res.statusCode).toBe(401);
    expect(resolver.resolveKey).not.toHaveBeenCalled();
  });

  it('returns 429 when team budget is exhausted in block mode', async () => {
    const resolver = { resolveKey: vi.fn().mockResolvedValue(resolvedKey) } as any;
    vi.spyOn(ProxyConfigCache, 'getTeamBudgetState').mockResolvedValue({
      hasBudget: true,
      budget: 100,
      spend: 120,
      enforcementMode: 'block',
    });

    const proxy = new ProxyService(resolver);
    const req = createMockReq();
    const res = createMockRes();

    await proxy.handleRequest(req as any, res as any, 'openai');

    expect(res.statusCode).toBe(429);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('attaches X-CostWatcher-Budget-Warning and forwards when exhausted in alert mode', async () => {
    const resolver = { resolveKey: vi.fn().mockResolvedValue(resolvedKey) } as any;
    vi.spyOn(ProxyConfigCache, 'getTeamBudgetState').mockResolvedValue({
      hasBudget: true,
      budget: 100,
      spend: 120,
      enforcementMode: 'alert',
    });
    fetchSpy.mockResolvedValue(
      new Response(JSON.stringify({ id: 'chatcmpl-1', model: 'gpt-4o-mini', usage: { prompt_tokens: 10, completion_tokens: 5 } }), {
        status: 200,
        headers: { 'content-type': 'application/json', 'x-request-id': 'req_123' },
      })
    );

    const proxy = new ProxyService(resolver);
    const req = createMockReq();
    const res = createMockRes();

    await proxy.handleRequest(req as any, res as any, 'openai');

    expect(res.statusCode).toBe(200);
    expect(res.headers['x-costwatcher-budget-warning']).toBe('exceeded');
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.openai.com/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer sk-real-provider-key' }),
      })
    );
    expect(ingestionQueue.add).toHaveBeenCalledWith(
      'usage_event',
      expect.objectContaining({ providerRequestId: 'req_123', isCacheHit: false })
    );
  });

  it('serves prompt cache HITs without calling upstream provider', async () => {
    const resolver = { resolveKey: vi.fn().mockResolvedValue(resolvedKey) } as any;
    vi.spyOn(ProxyConfigCache, 'getTeamCacheSettings').mockResolvedValue({
      cacheEnabled: true,
      cacheTtlSeconds: 600,
    });
    vi.spyOn(CacheService, 'get').mockResolvedValue({ id: 'cached-1', choices: [] });

    const proxy = new ProxyService(resolver);
    const req = createMockReq();
    const res = createMockRes();

    await proxy.handleRequest(req as any, res as any, 'openai');

    expect(res.statusCode).toBe(200);
    expect(res.headers['x-costwatcher-cache']).toBe('HIT');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(ingestionQueue.add).toHaveBeenCalledWith(
      'usage_event',
      expect.objectContaining({ isCacheHit: true })
    );
  });

  it('injects stream_options.include_usage for OpenAI streaming requests and passes through SSE chunks', async () => {
    const resolver = { resolveKey: vi.fn().mockResolvedValue(resolvedKey) } as any;
    const ssePayload =
      'data: {"model":"gpt-4o-mini","choices":[{"delta":{"content":"Hi"}}]}\n\n' +
      'data: {"model":"gpt-4o-mini","usage":{"prompt_tokens":12,"completion_tokens":4}}\n\n' +
      'data: [DONE]\n\n';
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(ssePayload));
        controller.close();
      },
    });
    fetchSpy.mockResolvedValue(
      new Response(stream, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      })
    );

    const proxy = new ProxyService(resolver);
    const req = createMockReq({
      body: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hi' }], stream: true },
    });
    const res = createMockRes();

    await proxy.handleRequest(req as any, res as any, 'openai');

    const sentBody = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(sentBody.stream_options).toEqual({ include_usage: true });
    expect(res.chunks.length).toBeGreaterThan(0);
    expect(ingestionQueue.add).toHaveBeenCalledWith(
      'usage_event',
      expect.objectContaining({
        responseBody: expect.objectContaining({
          model: 'gpt-4o-mini',
          usage: { prompt_tokens: 12, completion_tokens: 4 },
        }),
      })
    );
  });
});
