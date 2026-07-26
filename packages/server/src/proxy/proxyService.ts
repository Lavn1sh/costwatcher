import { Request, Response } from 'express';
import { KeyResolver } from './keyResolver';
import crypto from 'crypto';
import { db } from '../db/client';
import { ingestionQueue } from '../jobs/queue';
import { EncryptionService } from '../services/encryption.service';
import { CacheService } from '../services/cache.service';

export class ProxyService {
  constructor(
    private keyResolver: KeyResolver
  ) {}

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

    // Hash the key to look it up
    const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');
    const resolved = await this.keyResolver.resolveKey(keyHash);

    if (!resolved) {
      return res.status(401).json({ error: 'Invalid or inactive API Key' });
    }

    // Budget Enforcement: Block if spend >= budget
    try {
      const budgetRes = await db.query(
        `SELECT b.amount as budget, COALESCE(SUM(d.total_cost), 0) as spend
         FROM budgets b
         LEFT JOIN daily_team_cost d ON d.team_id = b.team_id AND date_trunc('month', d.date) = b.month
         WHERE b.team_id = $1 AND b.month = date_trunc('month', now())::date
         GROUP BY b.amount`,
         [resolved.team_id]
      );

      if (budgetRes.rows.length > 0) {
        const budget = Number(budgetRes.rows[0].budget);
        const spend = Number(budgetRes.rows[0].spend);
        if (spend >= budget) {
          return res.status(429).json({ error: 'Budget Exhausted. Request blocked by CostWatcher.' });
        }
      }
    } catch (err) {
      console.error('Error checking budget:', err);
      // Fail open on DB error for budget check to avoid breaking critical proxy flow
    }

    // Cache Settings Lookup
    let cacheEnabled = false;
    let cacheTtl = 3600;
    try {
      if (resolved.team_id) {
        const teamRes = await db.query('SELECT cache_enabled, cache_ttl_seconds FROM teams WHERE id = $1', [resolved.team_id]);
        if (teamRes.rows.length > 0) {
          cacheEnabled = teamRes.rows[0].cache_enabled;
          cacheTtl = teamRes.rows[0].cache_ttl_seconds;
        }
      }
    } catch (err) {
      console.error('Error fetching cache settings:', err);
    }

    // Attempt Cache Hit
    let cacheHash: string | null = null;
    if (cacheEnabled && req.body && req.body.messages) {
      cacheHash = CacheService.generateHash(resolved.team_id, req.body.model, req.body.messages, req.body.temperature);
      const cachedResponse = await CacheService.get(cacheHash);
      if (cachedResponse) {
        res.status(200).json(cachedResponse);
        
        // Asynchronously queue usage event via BullMQ
        ingestionQueue.add('usage_event', {
          resolvedKey: resolved,
          providerName,
          endpoint: req.path,
          responseBody: cachedResponse,
          statusCode: 200,
          latencyMs: Date.now() - startTime,
          endUserId,
          tags,
          isCacheHit: true
        }).catch(err => console.error('Failed to enqueue ingestion:', err));
        
        return; // Early return on Cache Hit
      }
    }

    // Determine target URL
    let targetUrl = null;
    let realKey = null;

    if (providerName === 'openai') {
      targetUrl = `https://api.openai.com${req.path.replace('/openai', '')}`;
    } else if (providerName === 'anthropic') {
      targetUrl = `https://api.anthropic.com${req.path.replace('/anthropic', '')}`;
    } else if (providerName === 'gemini') {
      targetUrl = `https://generativelanguage.googleapis.com${req.path.replace('/gemini', '')}`;
    } else if (providerName === 'groq') {
      targetUrl = `https://api.groq.com${req.path.replace('/groq', '')}`;
    }

    if (!targetUrl) {
      return res.status(404).json({ error: 'Provider not supported' });
    }

    try {
      // Dynamic Key Lookup
      // Order of precedence: team-specific key, then org-wide key
      const keyRes = await db.query(
        `SELECT encrypted_key FROM provider_keys 
         WHERE org_id = $1 AND provider = $2 AND (team_id = $3 OR team_id IS NULL)
         ORDER BY team_id NULLS LAST LIMIT 1`,
        [resolved.org_id, providerName, resolved.team_id]
      );
      
      if (keyRes.rows.length === 0) {
        return res.status(500).json({ error: `No ${providerName} integration configured for this organization.` });
      }

      realKey = EncryptionService.decrypt(keyRes.rows[0].encrypted_key);
    } catch (err) {
      console.error('Error fetching dynamic provider key', err);
      return res.status(500).json({ error: 'Internal Server Error fetching provider key' });
    }

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      };

      if (providerName === 'openai' || providerName === 'groq') {
        headers['Authorization'] = `Bearer ${realKey}`;
      } else if (providerName === 'anthropic') {
        headers['x-api-key'] = realKey;
        headers['anthropic-version'] = req.header('anthropic-version') || '2023-06-01';
      } else if (providerName === 'gemini') {
        headers['x-goog-api-key'] = realKey;
      }

      // Forward request
      const providerRes = await fetch(targetUrl, {
        method: req.method,
        headers,
        body: ['GET', 'HEAD'].includes(req.method) ? undefined : JSON.stringify(req.body)
      });

      const responseBody = await providerRes.json();
      const latencyMs = Date.now() - startTime;

      // Send response back to client immediately
      res.status(providerRes.status).json(responseBody);

      if (cacheEnabled && cacheHash && providerRes.status === 200) {
        CacheService.set(cacheHash, responseBody, cacheTtl).catch(err => console.error('Failed to set cache', err));
      }

      // Asynchronously queue usage event via BullMQ
      ingestionQueue.add('usage_event', {
        resolvedKey: resolved,
        providerName,
        endpoint: req.path,
        responseBody,
        statusCode: providerRes.status,
        latencyMs,
        endUserId,
        tags,
        isCacheHit: false
      }).catch(err => console.error('Failed to enqueue ingestion:', err));

    } catch (err) {
      console.error('Proxy error:', err);
      res.status(502).json({ error: 'Error connecting to provider' });
    }
  }
}
