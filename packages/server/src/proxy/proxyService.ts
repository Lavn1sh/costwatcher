import { Request, Response } from 'express';
import { KeyResolver } from './keyResolver';
import { ProxyConfigCache, CachedProviderConnection } from './proxyCache';
import crypto from 'crypto';
import { ingestionQueue } from '../jobs/queue';
import { EncryptionService } from '../services/encryption.service';
import { CacheService } from '../services/cache.service';
import { MetricsService } from '../services/metrics.service';
import { getOrgProxyRpmLimit } from '../config/runtime';

const OPENAI_STYLE_PROVIDERS = new Set(['openai', 'groq', 'openrouter', 'together', 'deepseek', 'custom']);
const TRANSIENT_STATUS_CODES = new Set([502, 503, 504]);

function isBinaryContentType(contentType: string): boolean {
  const ct = contentType.toLowerCase();
  return (
    ct.startsWith('audio/') ||
    ct.startsWith('image/') ||
    ct.startsWith('video/') ||
    ct.includes('application/octet-stream') ||
    ct.includes('application/pdf')
  );
}

function mergeUsageFields(target: Record<string, any> | null, incoming: Record<string, any>): Record<string, any> {
  const merged: Record<string, any> = { ...(target || {}) };
  for (const [k, v] of Object.entries(incoming)) {
    if (v !== undefined && v !== null && (v !== 0 || merged[k] === undefined)) {
      merged[k] = v;
    }
  }
  return merged;
}

function isModelAllowed(requestedModel: string | undefined, allowedModels?: string[] | null): boolean {
  if (!allowedModels || allowedModels.length === 0) return true;
  if (!requestedModel) return true;
  return allowedModels.some(
    (allowed) => requestedModel === allowed || requestedModel.startsWith(`${allowed}-`)
  );
}

function buildTargetUrl(
  providerName: string,
  strippedPath: string,
  queryString: string,
  customBaseUrl: string | null
): string | null {
  const ensureLeadingSlash = (p: string) => (p.startsWith('/') ? p : `/${p}`);
  const ensureV1 = (p: string) =>
    p.startsWith('/v1/') || p === '/v1' ? p : `/v1${ensureLeadingSlash(p)}`;

  if (customBaseUrl) {
    const base = customBaseUrl.replace(/\/+$/, '');
    const suffix = base.endsWith('/v1')
      ? strippedPath.replace(/^\/v1(?=\/|$)/, '') || '/'
      : ensureLeadingSlash(strippedPath);
    return `${base}${ensureLeadingSlash(suffix)}${queryString}`;
  }

  switch (providerName) {
    case 'openai':
      return `https://api.openai.com${ensureV1(strippedPath)}${queryString}`;
    case 'anthropic':
      return `https://api.anthropic.com${ensureV1(strippedPath)}${queryString}`;
    case 'gemini':
      return `https://generativelanguage.googleapis.com${ensureLeadingSlash(strippedPath)}${queryString}`;
    case 'groq': {
      const normalized = strippedPath.startsWith('/openai/v1/')
        ? strippedPath
        : strippedPath.startsWith('/v1/')
          ? `/openai${strippedPath}`
          : `/openai/v1${ensureLeadingSlash(strippedPath)}`;
      return `https://api.groq.com${normalized}${queryString}`;
    }
    case 'openrouter': {
      const normalized = strippedPath.startsWith('/api/v1/')
        ? strippedPath
        : strippedPath.startsWith('/v1/')
          ? `/api${strippedPath}`
          : `/api/v1${ensureLeadingSlash(strippedPath)}`;
      return `https://openrouter.ai${normalized}${queryString}`;
    }
    case 'together':
      return `https://api.together.xyz${ensureV1(strippedPath)}${queryString}`;
    case 'deepseek':
      return `https://api.deepseek.com${ensureV1(strippedPath)}${queryString}`;
    default:
      return null;
  }
}

async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  options: { timeoutMs: number; maxRetries: number; allowRetry: boolean }
): Promise<globalThis.Response> {
  let attempt = 0;
  while (true) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);

      if (
        options.allowRetry &&
        attempt < options.maxRetries &&
        TRANSIENT_STATUS_CODES.has(response.status)
      ) {
        attempt++;
        const backoffMs = 200 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 100);
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }

      return response;
    } catch (err: any) {
      clearTimeout(timer);
      const isAbort = err?.name === 'AbortError';
      if (!isAbort && options.allowRetry && attempt < options.maxRetries) {
        attempt++;
        const backoffMs = 200 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 100);
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }
      throw err;
    }
  }
}

export class ProxyService {
  constructor(private keyResolver: KeyResolver) {}

  async handleRequest(req: Request, res: Response, providerName: string) {
    const startTime = Date.now();
    const apiKey = req.header('X-CostWatcher-Key');
    const endUserId = req.header('X-CostWatcher-End-User') || null;

    // Extract tags
    const tags: Record<string, string> = {};
    for (const [key, value] of Object.entries(req.headers)) {
      if (key.toLowerCase().startsWith('x-costwatcher-tag-') && typeof value === 'string') {
        const tagKey = key.toLowerCase().replace('x-costwatcher-tag-', '');
        tags[tagKey] = value;
      }
    }

    if (!apiKey) {
      return res.status(401).json({ error: 'Missing X-CostWatcher-Key' });
    }

    // Hash the key to look it up (Redis-cached)
    const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');
    const resolved = await this.keyResolver.resolveKey(keyHash);

    if (!resolved) {
      return res.status(401).json({ error: 'Invalid or inactive API Key' });
    }

    // Guardrail 1: Key expiration
    if (resolved.expires_at && new Date() > new Date(resolved.expires_at)) {
      return res.status(401).json({ error: 'API Key has expired' });
    }

    const isRawBody = Buffer.isBuffer(req.body);
    const jsonBody: Record<string, any> | null =
      !isRawBody && req.body && typeof req.body === 'object' ? req.body : null;
    const isStreaming = Boolean(jsonBody?.stream);

    const strippedPath = req.path.replace(new RegExp(`^/${providerName}`), '') || '/';
    const geminiModelMatch = providerName === 'gemini' ? strippedPath.match(/models\/([^:/]+)/) : null;
    const requestedModel: string | undefined = jsonBody?.model || geminiModelMatch?.[1];

    // Guardrail 2: Per-key model allowlist
    if (!isModelAllowed(requestedModel, resolved.allowed_models)) {
      return res.status(403).json({
        error: `Model '${requestedModel}' is not permitted for this API key.`,
      });
    }

    // Guardrail 3: Per-key RPM rate limit
    if (resolved.rate_limit_rpm && resolved.rate_limit_rpm > 0) {
      const rate = await ProxyConfigCache.checkKeyRateLimit(resolved.id, resolved.rate_limit_rpm);
      res.setHeader('X-RateLimit-Limit', String(resolved.rate_limit_rpm));
      res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        return res.status(429).json({ error: 'Per-key rate limit exceeded.' });
      }
    }

    // Guardrail 4: Per-organization RPM rate limit (noisy-neighbor protection in cloud/multi-tenant)
    const orgRpmLimit = getOrgProxyRpmLimit();
    if (orgRpmLimit > 0) {
      const orgRate = await ProxyConfigCache.checkOrgRateLimit(resolved.org_id, orgRpmLimit);
      if (!orgRate.allowed) {
        res.setHeader('Retry-After', String(orgRate.retryAfterSeconds));
        res.setHeader('X-RateLimit-Scope', 'organization');
        return res.status(429).json({ error: 'Organization proxy rate limit exceeded.' });
      }
    }

    // Fetch budget status, cache settings, and encrypted provider connection in parallel via Redis
    let budgetState = { hasBudget: false, budget: 0, spend: 0, enforcementMode: 'alert' as 'alert' | 'block' };
    let cacheSettings = { cacheEnabled: false, cacheTtlSeconds: 3600 };
    let providerConn: CachedProviderConnection | null = null;

    try {
      const [bState, cSettings, conn] = await Promise.all([
        ProxyConfigCache.getTeamBudgetState(resolved.team_id).catch((err) => {
          console.error('Error checking budget (failing open):', err);
          return budgetState;
        }),
        ProxyConfigCache.getTeamCacheSettings(resolved.team_id).catch((err) => {
          console.error('Error fetching cache settings:', err);
          return cacheSettings;
        }),
        ProxyConfigCache.getProviderConnection(resolved.org_id, resolved.team_id, providerName),
      ]);
      budgetState = bState;
      cacheSettings = cSettings;
      providerConn = conn;
    } catch (err) {
      console.error('Error fetching proxy config:', err);
      return res.status(500).json({ error: 'Internal Server Error fetching provider key' });
    }

    // Budget Enforcement: soft-warn ('alert') or hard-block ('block') if spend >= budget
    if (budgetState.hasBudget && budgetState.budget > 0 && budgetState.spend >= budgetState.budget) {
      if (budgetState.enforcementMode === 'block') {
        return res.status(429).json({ error: 'Budget Exhausted. Request blocked by CostWatcher.' });
      }
      res.setHeader('X-CostWatcher-Budget-Warning', 'exceeded');
    }

    // Attempt Prompt Cache Hit (JSON chat/generate requests only, never streaming)
    let cacheHash: string | null = null;
    if (cacheSettings.cacheEnabled && !isStreaming && jsonBody && (jsonBody.messages || jsonBody.contents)) {
      cacheHash = CacheService.generateHash({
        orgId: resolved.org_id,
        teamId: resolved.team_id,
        providerName,
        endpoint: req.path,
        body: jsonBody,
      });
      const cachedResponse = await CacheService.get(cacheHash, resolved.org_id);
      if (cachedResponse) {
        const hitLatencyMs = Date.now() - startTime;
        MetricsService.recordCacheResult(true);
        MetricsService.recordProxyRequest(providerName, 200, hitLatencyMs);
        res.setHeader('X-CostWatcher-Cache', 'HIT');
        res.status(200).json(cachedResponse);

        ingestionQueue
          .add('usage_event', {
            resolvedKey: resolved,
            providerName,
            endpoint: req.path,
            responseBody: cachedResponse,
            requestModel: requestedModel,
            statusCode: 200,
            latencyMs: hitLatencyMs,
            endUserId,
            tags,
            isCacheHit: true,
          })
          .catch((err) => console.error('Failed to enqueue ingestion:', err));

        return;
      }
      MetricsService.recordCacheResult(false);
    }

    if (!providerConn) {
      return res.status(500).json({ error: `No ${providerName} integration configured for this organization.` });
    }

    // Determine target URL, preserving query strings & optional customBaseUrl
    const queryIndex = req.originalUrl.indexOf('?');
    const queryString = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
    const targetUrl = buildTargetUrl(providerName, strippedPath, queryString, providerConn.customBaseUrl);

    if (!targetUrl) {
      return res.status(404).json({ error: 'Provider not supported' });
    }

    let realKey: string;
    try {
      realKey = EncryptionService.decrypt(providerConn.encryptedKey);
    } catch (err) {
      console.error('Error decrypting provider key:', err);
      return res.status(500).json({ error: 'Internal Server Error decrypting provider key' });
    }

    try {
      const incomingContentType = req.header('content-type');
      const headers: Record<string, string> = {};
      if (incomingContentType) {
        headers['Content-Type'] = incomingContentType;
      } else if (!['GET', 'HEAD'].includes(req.method)) {
        headers['Content-Type'] = 'application/json';
      }

      if (OPENAI_STYLE_PROVIDERS.has(providerName)) {
        headers['Authorization'] = `Bearer ${realKey}`;
      } else if (providerName === 'anthropic') {
        headers['x-api-key'] = realKey;
        headers['anthropic-version'] = req.header('anthropic-version') || '2023-06-01';
      } else if (providerName === 'gemini') {
        headers['x-goog-api-key'] = realKey;
      }

      // Prepare outbound body: pass raw bytes for multipart/binary, or JSON (with stream usage injection)
      let outboundBody: BodyInit | undefined;
      if (!['GET', 'HEAD'].includes(req.method)) {
        if (isRawBody) {
          const rawBuf = req.body as Buffer;
          const copy = new Uint8Array(new ArrayBuffer(rawBuf.byteLength));
          copy.set(rawBuf);
          outboundBody = copy;
        } else if (jsonBody) {
          let payloadToSend = jsonBody;
          const injectStreamUsage = process.env.PROXY_INJECT_STREAM_USAGE !== 'false';
          if (
            injectStreamUsage &&
            isStreaming &&
            OPENAI_STYLE_PROVIDERS.has(providerName) &&
            strippedPath.includes('chat/completions') &&
            jsonBody.stream_options?.include_usage === undefined
          ) {
            payloadToSend = {
              ...jsonBody,
              stream_options: { ...(jsonBody.stream_options || {}), include_usage: true },
            };
          }
          outboundBody = JSON.stringify(payloadToSend);
        }
      }

      const timeoutMs = Math.max(1000, parseInt(process.env.PROXY_UPSTREAM_TIMEOUT_MS || '60000', 10) || 60000);
      const maxRetries = Math.max(0, Math.min(3, parseInt(process.env.PROXY_MAX_RETRIES || '2', 10) || 0));

      const providerRes = await fetchWithTimeoutAndRetry(
        targetUrl,
        {
          method: req.method,
          headers,
          body: outboundBody,
        },
        {
          timeoutMs,
          maxRetries,
          allowRetry: !isStreaming && !isRawBody,
        }
      );

      const contentType = providerRes.headers.get('content-type') || '';
      const providerRequestId =
        providerRes.headers.get('x-request-id') || providerRes.headers.get('request-id') || null;

      // 1. Streaming SSE response passthrough + incremental usage extraction
      if (contentType.includes('text/event-stream') && providerRes.body) {
        res.status(providerRes.status);
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');

        const decoder = new TextDecoder();
        let sseBuffer = '';
        let streamedModel: string = requestedModel || 'unknown';
        let streamedUsage: Record<string, any> | null = null;

        for await (const chunk of providerRes.body as unknown as AsyncIterable<Uint8Array>) {
          res.write(chunk);
          sseBuffer += decoder.decode(chunk, { stream: true });
          const lines = sseBuffer.split('\n');
          sseBuffer = lines.pop() || '';
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload);
              if (parsed.model) streamedModel = parsed.model;
              if (parsed.message?.model) streamedModel = parsed.message.model;
              if (parsed.usage) streamedUsage = mergeUsageFields(streamedUsage, parsed.usage);
              if (parsed.message?.usage) streamedUsage = mergeUsageFields(streamedUsage, parsed.message.usage);
              if (parsed.usageMetadata) streamedUsage = mergeUsageFields(streamedUsage, parsed.usageMetadata);
            } catch {
              // Ignore non-JSON SSE keepalive/comment frames
            }
          }
        }
        res.end();

        const latencyMs = Date.now() - startTime;
        MetricsService.recordProxyRequest(providerName, providerRes.status, latencyMs);
        const syntheticBody =
          providerName === 'gemini'
            ? { modelVersion: streamedModel, usageMetadata: streamedUsage }
            : { model: streamedModel, usage: streamedUsage };

        ingestionQueue
          .add('usage_event', {
            resolvedKey: resolved,
            providerName,
            endpoint: req.path,
            responseBody: syntheticBody,
            requestModel: requestedModel,
            providerRequestId,
            statusCode: providerRes.status,
            latencyMs,
            endUserId,
            tags,
            isCacheHit: false,
          })
          .catch((err) => console.error('Failed to enqueue ingestion:', err));
        return;
      }

      // 2. Binary response passthrough (TTS audio, generated images, files)
      if (isBinaryContentType(contentType)) {
        const buf = Buffer.from(await providerRes.arrayBuffer());
        const latencyMs = Date.now() - startTime;
        MetricsService.recordProxyRequest(providerName, providerRes.status, latencyMs);
        res.setHeader('Content-Type', contentType);
        res.status(providerRes.status).send(buf);

        ingestionQueue
          .add('usage_event', {
            resolvedKey: resolved,
            providerName,
            endpoint: req.path,
            responseBody: {},
            requestModel: requestedModel,
            providerRequestId,
            statusCode: providerRes.status,
            latencyMs,
            endUserId,
            tags,
            isCacheHit: false,
          })
          .catch((err) => console.error('Failed to enqueue ingestion:', err));
        return;
      }

      // 3. JSON / text response
      const rawText = await providerRes.text();
      const latencyMs = Date.now() - startTime;
      MetricsService.recordProxyRequest(providerName, providerRes.status, latencyMs);
      let responseBody: any = null;
      try {
        responseBody = rawText ? JSON.parse(rawText) : {};
      } catch {
        responseBody = null;
      }

      if (responseBody !== null) {
        res.status(providerRes.status).json(responseBody);
      } else {
        if (contentType) res.setHeader('Content-Type', contentType);
        res.status(providerRes.status).send(rawText);
      }

      if (cacheSettings.cacheEnabled && cacheHash && responseBody && providerRes.status === 200) {
        CacheService.set(cacheHash, responseBody, cacheSettings.cacheTtlSeconds, resolved.org_id).catch((err) =>
          console.error('Failed to set cache', err)
        );
      }

      ingestionQueue
        .add('usage_event', {
          resolvedKey: resolved,
          providerName,
          endpoint: req.path,
          responseBody: responseBody || {},
          requestModel: requestedModel,
          providerRequestId: providerRequestId || responseBody?.id || null,
          statusCode: providerRes.status,
          latencyMs,
          endUserId,
          tags,
          isCacheHit: false,
        })
        .catch((err) => console.error('Failed to enqueue ingestion:', err));
    } catch (err: any) {
      console.error('Proxy error:', err);
      const errStatus = err?.name === 'AbortError' ? 504 : 502;
      MetricsService.recordProxyRequest(providerName, errStatus, Date.now() - startTime);
      if (!res.headersSent) {
        if (err?.name === 'AbortError') {
          res.status(504).json({ error: 'Upstream provider timed out' });
        } else {
          res.status(502).json({ error: 'Error connecting to provider' });
        }
      }
    }
  }
}
