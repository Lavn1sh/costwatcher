import { Request, Response } from 'express';
import { KeyResolver } from './keyResolver';
import { ProxyConfigCache } from './proxyCache';
import crypto from 'crypto';
import { ingestionQueue } from '../jobs/queue';
import { EncryptionService } from '../services/encryption.service';
import { CacheService } from '../services/cache.service';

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

    // Determine target URL, preserving query strings and normalizing version prefixes
    const queryIndex = req.originalUrl.indexOf('?');
    const queryString = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
    const strippedPath = req.path.replace(new RegExp(`^/${providerName}`), '') || '/';

    let targetUrl: string | null = null;
    if (providerName === 'openai') {
      const normalizedPath =
        strippedPath.startsWith('/v1/') || strippedPath === '/v1'
          ? strippedPath
          : `/v1${strippedPath.startsWith('/') ? '' : '/'}${strippedPath}`;
      targetUrl = `https://api.openai.com${normalizedPath}${queryString}`;
    } else if (providerName === 'anthropic') {
      const normalizedPath =
        strippedPath.startsWith('/v1/') || strippedPath === '/v1'
          ? strippedPath
          : `/v1${strippedPath.startsWith('/') ? '' : '/'}${strippedPath}`;
      targetUrl = `https://api.anthropic.com${normalizedPath}${queryString}`;
    } else if (providerName === 'gemini') {
      targetUrl = `https://generativelanguage.googleapis.com${strippedPath}${queryString}`;
    } else if (providerName === 'groq') {
      const normalizedPath = strippedPath.startsWith('/openai/v1/')
        ? strippedPath
        : strippedPath.startsWith('/v1/')
          ? `/openai${strippedPath}`
          : `/openai/v1${strippedPath.startsWith('/') ? '' : '/'}${strippedPath}`;
      targetUrl = `https://api.groq.com${normalizedPath}${queryString}`;
    }

    if (!targetUrl) {
      return res.status(404).json({ error: 'Provider not supported' });
    }

    // Fetch budget status, cache settings, and encrypted provider key in parallel via Redis hot-path cache
    let budgetState = { hasBudget: false, budget: 0, spend: 0, enforcementMode: 'alert' as 'alert' | 'block' };
    let cacheSettings = { cacheEnabled: false, cacheTtlSeconds: 3600 };
    let encryptedKey: string | null = null;

    try {
      const [bState, cSettings, encKey] = await Promise.all([
        ProxyConfigCache.getTeamBudgetState(resolved.team_id).catch((err) => {
          console.error('Error checking budget (failing open):', err);
          return budgetState;
        }),
        ProxyConfigCache.getTeamCacheSettings(resolved.team_id).catch((err) => {
          console.error('Error fetching cache settings:', err);
          return cacheSettings;
        }),
        ProxyConfigCache.getEncryptedProviderKey(resolved.org_id, resolved.team_id, providerName),
      ]);
      budgetState = bState;
      cacheSettings = cSettings;
      encryptedKey = encKey;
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

    const isRawBody = Buffer.isBuffer(req.body);
    const jsonBody: Record<string, any> | null =
      !isRawBody && req.body && typeof req.body === 'object' ? req.body : null;
    const isStreaming = Boolean(jsonBody?.stream);

    // Attempt Prompt Cache Hit (JSON chat/generate requests only, never streaming)
    let cacheHash: string | null = null;
    if (cacheSettings.cacheEnabled && !isStreaming && jsonBody && (jsonBody.messages || jsonBody.contents)) {
      cacheHash = CacheService.generateHash({
        teamId: resolved.team_id,
        providerName,
        endpoint: req.path,
        body: jsonBody,
      });
      const cachedResponse = await CacheService.get(cacheHash);
      if (cachedResponse) {
        res.setHeader('X-CostWatcher-Cache', 'HIT');
        res.status(200).json(cachedResponse);

        ingestionQueue
          .add('usage_event', {
            resolvedKey: resolved,
            providerName,
            endpoint: req.path,
            responseBody: cachedResponse,
            requestModel: jsonBody.model,
            statusCode: 200,
            latencyMs: Date.now() - startTime,
            endUserId,
            tags,
            isCacheHit: true,
          })
          .catch((err) => console.error('Failed to enqueue ingestion:', err));

        return;
      }
    }

    if (!encryptedKey) {
      return res.status(500).json({ error: `No ${providerName} integration configured for this organization.` });
    }

    let realKey: string;
    try {
      realKey = EncryptionService.decrypt(encryptedKey);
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

      if (providerName === 'openai' || providerName === 'groq') {
        headers['Authorization'] = `Bearer ${realKey}`;
      } else if (providerName === 'anthropic') {
        headers['x-api-key'] = realKey;
        headers['anthropic-version'] = req.header('anthropic-version') || '2023-06-01';
      } else if (providerName === 'gemini') {
        headers['x-goog-api-key'] = realKey;
      }

      // Prepare outbound body: pass raw Buffer for multipart/binary, or JSON (with stream usage injection)
      let outboundBody: string | Uint8Array | undefined;
      if (!['GET', 'HEAD'].includes(req.method)) {
        if (isRawBody) {
          outboundBody = req.body as Buffer;
        } else if (jsonBody) {
          let payloadToSend = jsonBody;
          const injectStreamUsage = process.env.PROXY_INJECT_STREAM_USAGE !== 'false';
          if (
            injectStreamUsage &&
            isStreaming &&
            (providerName === 'openai' || providerName === 'groq') &&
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

      // Forward request
      const providerRes = await fetch(targetUrl, {
        method: req.method,
        headers,
        body: outboundBody,
      });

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
        let streamedModel: string = jsonBody?.model || 'unknown';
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
            requestModel: jsonBody?.model,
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
        res.setHeader('Content-Type', contentType);
        res.status(providerRes.status).send(buf);

        ingestionQueue
          .add('usage_event', {
            resolvedKey: resolved,
            providerName,
            endpoint: req.path,
            responseBody: {},
            requestModel: jsonBody?.model,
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
        CacheService.set(cacheHash, responseBody, cacheSettings.cacheTtlSeconds).catch((err) =>
          console.error('Failed to set cache', err)
        );
      }

      ingestionQueue
        .add('usage_event', {
          resolvedKey: resolved,
          providerName,
          endpoint: req.path,
          responseBody: responseBody || {},
          requestModel: jsonBody?.model,
          providerRequestId: providerRequestId || responseBody?.id || null,
          statusCode: providerRes.status,
          latencyMs,
          endUserId,
          tags,
          isCacheHit: false,
        })
        .catch((err) => console.error('Failed to enqueue ingestion:', err));
    } catch (err) {
      console.error('Proxy error:', err);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Error connecting to provider' });
      }
    }
  }
}
